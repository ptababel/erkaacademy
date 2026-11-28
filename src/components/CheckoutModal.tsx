import React, { useState } from 'react';
import { CheckCircle2, Copy, CreditCard, QrCode, Tag, Upload, X } from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType, uploadImageAsset } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useToast } from './Toast';
import { formatRupiah, generateInvoiceCode } from '../utils/formatters';
import type { PackageItem, TransactionItem } from '../types';

interface CheckoutModalProps {
  pkg: PackageItem | null;
  existingTx?: TransactionItem | null;
  onClose: () => void;
  onCompleted: () => void;
}

export function CheckoutModal({ pkg, existingTx, onClose, onCompleted }: CheckoutModalProps) {
  const { user, profile, appSettings, getIdToken } = useAuth();
  const { showToast } = useToast();

  const [paymentMethod, setPaymentMethod] = useState<'TRANSFER_BANK' | 'QRIS'>('TRANSFER_BANK');
  const [voucherCode, setVoucherCode] = useState('');
  const [voucherApplied, setVoucherApplied] = useState<{
    code: string;
    discountAmount: number;
    finalPrice: number;
  } | null>(null);
  const [checkingVoucher, setCheckingVoucher] = useState(false);

  const [activeTx, setActiveTx] = useState<TransactionItem | null>(existingTx || null);
  const [creatingTx, setCreatingTx] = useState(false);

  // Proof upload state
  const [senderName, setSenderName] = useState(profile?.fullName || '');
  const [bankName, setBankName] = useState('');
  const [transferAmount, setTransferAmount] = useState(
    existingTx ? String(existingTx.finalPrice) : String(pkg?.promoPrice ?? 0)
  );
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [uploadingProof, setUploadingProof] = useState(false);

  if (!pkg && !activeTx) return null;

  const basePrice = activeTx ? activeTx.basePrice : pkg?.promoPrice ?? 0;
  const finalPrice = activeTx
    ? activeTx.finalPrice
    : voucherApplied
    ? voucherApplied.finalPrice
    : basePrice;

  const handleApplyVoucher = async () => {
    if (!voucherCode.trim() || !pkg) return;
    setCheckingVoucher(true);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/vouchers/validate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code: voucherCode.trim(), packageId: pkg.id }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        showToast(data.error || 'Voucher tidak valid.', 'error');
        setVoucherApplied(null);
      } else {
        setVoucherApplied({
          code: data.code,
          discountAmount: data.discountAmount,
          finalPrice: data.finalPrice,
        });
        setTransferAmount(String(data.finalPrice));
        showToast(`Voucher ${data.code} berhasil diterapkan!`, 'success');
      }
    } catch {
      showToast('Gagal memvalidasi voucher pada server.', 'error');
    } finally {
      setCheckingVoucher(false);
    }
  };

  const handleCreateInvoice = async () => {
    if (!user || !pkg) return;
    if (!user.emailVerified) {
      showToast('Verifikasi email Anda terlebih dahulu sebelum membuat transaksi.', 'warning');
      return;
    }
    setCreatingTx(true);
    try {
      const txId = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const invoiceCode = generateInvoiceCode();
      const newTx: TransactionItem = {
        id: txId,
        invoiceCode,
        userId: user.uid,
        userName: profile?.fullName || user.displayName || 'Peserta',
        userEmail: user.email || '',
        packageId: pkg.id,
        packageTitle: pkg.title,
        basePrice,
        discountAmount: voucherApplied?.discountAmount || 0,
        voucherCode: voucherApplied?.code || '',
        finalPrice,
        paymentMethod,
        status: 'Pending Payment',
      };

      await setDoc(doc(db, 'transactions', txId), {
        ...newTx,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setActiveTx(newTx);
      setTransferAmount(String(finalPrice));
      showToast(`Invoice ${invoiceCode} berhasil dibuat.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'transactions');
    } finally {
      setCreatingTx(false);
    }
  };

  const handleUploadProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeTx || !proofFile) {
      showToast('Pilih gambar bukti transfer/QRIS terlebih dahulu.', 'warning');
      return;
    }
    setUploadingProof(true);
    try {
      const uploaded = await uploadImageAsset(proofFile, 'payment_proofs');
      const proofId = `proof_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      await setDoc(doc(db, 'payment_proofs', proofId), {
        id: proofId,
        transactionId: activeTx.id,
        userId: user.uid,
        imageUrl: uploaded.url,
        senderName: senderName.trim() || profile?.fullName || 'Peserta',
        bankName: bankName.trim() || paymentMethod,
        transferAmount: Number(transferAmount) || activeTx.finalPrice,
        notes: '',
        uploadedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'transactions', activeTx.id), {
        status: 'Waiting Verification',
        paymentProofId: proofId,
        paymentMethod,
        updatedAt: serverTimestamp(),
      });

      const notifId = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        targetRole: 'ADMIN',
        targetUserId: '',
        title: `Bukti Pembayaran Baru (${activeTx.invoiceCode})`,
        message: `${profile?.fullName || user.email} mengunggah bukti pembayaran untuk ${activeTx.packageTitle} senilai ${formatRupiah(activeTx.finalPrice)}.`,
        type: 'payment_verification',
        relatedId: activeTx.id,
        isRead: false,
        createdAt: serverTimestamp(),
      });

      showToast(
        'Bukti pembayaran terkirim! Paket akan aktif otomatis setelah diverifikasi oleh admin.',
        'success'
      );
      onCompleted();
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengunggah bukti pembayaran.', 'error');
    } finally {
      setUploadingProof(false);
    }
  };

  const copyText = (text: string) => {
    navigator.clipboard.writeText(text);
    showToast('Disalin ke clipboard.', 'info');
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-[#0F172A]/65 backdrop-blur-xs p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white rounded-2xl border border-slate-200 max-w-xl w-full p-6 shadow-xl my-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-[#14B8A6] uppercase tracking-wider">
              Pembayaran Paket Try Out
            </p>
            <h2 className="text-xl font-bold text-[#0F172A]">
              {activeTx ? `Invoice ${activeTx.invoiceCode}` : pkg?.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal checkout"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!activeTx ? (
          <div className="mt-5 space-y-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-slate-600">Paket Dipilih</span>
                <span className="font-bold text-[#0F172A]">{pkg?.title}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-slate-600">Harga Paket</span>
                <span className="font-semibold tabular-nums">{formatRupiah(basePrice)}</span>
              </div>
              {voucherApplied && (
                <div className="flex justify-between text-sm text-[#22C55E]">
                  <span>Diskon Voucher ({voucherApplied.code})</span>
                  <span className="font-semibold tabular-nums">
                    -{formatRupiah(voucherApplied.discountAmount)}
                  </span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-200 flex justify-between text-base font-extrabold text-[#0F172A]">
                <span>Total Bayar</span>
                <span className="tabular-nums text-[#2563EB]">{formatRupiah(finalPrice)}</span>
              </div>
            </div>

            {/* Voucher input */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Punya Kode Voucher?
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={voucherCode}
                    onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                    placeholder="Contoh: PEJUANGASN"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleApplyVoucher}
                  disabled={checkingVoucher || !voucherCode.trim()}
                  className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50"
                >
                  {checkingVoucher ? 'Cek...' : 'Terapkan'}
                </button>
              </div>
            </div>

            {/* Payment method */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Metode Pembayaran Manual
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('TRANSFER_BANK')}
                  className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-colors ${
                    paymentMethod === 'TRANSFER_BANK'
                      ? 'border-[#2563EB] bg-blue-50/60 text-[#0F172A]'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <CreditCard className="w-5 h-5 text-[#2563EB] shrink-0" />
                  <div>
                    <div className="text-xs font-bold">Transfer Bank</div>
                    <div className="text-[11px] text-slate-500">{appSettings.bankName}</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('QRIS')}
                  className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-colors ${
                    paymentMethod === 'QRIS'
                      ? 'border-[#2563EB] bg-blue-50/60 text-[#0F172A]'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <QrCode className="w-5 h-5 text-[#14B8A6] shrink-0" />
                  <div>
                    <div className="text-xs font-bold">QRIS Merchant</div>
                    <div className="text-[11px] text-slate-500">E-Wallet / Mobile Banking</div>
                  </div>
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCreateInvoice}
              disabled={creatingTx}
              className="w-full py-3 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-bold transition-colors disabled:opacity-60"
            >
              {creatingTx ? 'Membuat Invoice...' : `Buat Invoice · ${formatRupiah(finalPrice)}`}
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Status Transaksi</span>
                <span className="font-bold text-[#2563EB]">{activeTx.status}</span>
              </div>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-sm font-semibold text-[#0F172A]">Nominal Transfer</span>
                <span className="text-xl font-extrabold text-[#0F172A] tabular-nums">
                  {formatRupiah(activeTx.finalPrice)}
                </span>
              </div>
            </div>

            {/* Payment Instructions */}
            <div className="p-4 rounded-xl border border-slate-200 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Instruksi Pembayaran ({paymentMethod === 'QRIS' ? 'QRIS' : appSettings.bankName})
              </div>

              {paymentMethod === 'TRANSFER_BANK' ? (
                <div className="flex items-center justify-between gap-3 bg-slate-50 p-3 rounded-xl">
                  <div>
                    <div className="text-xs text-slate-500">{appSettings.bankName}</div>
                    <div className="text-lg font-mono-num font-bold text-[#0F172A]">
                      {appSettings.bankAccountNumber}
                    </div>
                    <div className="text-xs text-slate-600">
                      a.n. {appSettings.bankAccountHolder}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(appSettings.bankAccountNumber)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold hover:bg-slate-50 inline-flex items-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Salin
                  </button>
                </div>
              ) : (
                <div className="text-center space-y-2">
                  <img
                    src={appSettings.qrisImageUrl || '/qris-erka.png'}
                    alt="QRIS Merchant ERKA ACADEMY"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const img = e.currentTarget;
                      if (!img.src.endsWith('/qris-erka.png')) {
                        img.src = '/qris-erka.png';
                      }
                    }}
                    className="w-48 h-48 mx-auto rounded-xl border border-slate-200 object-contain bg-white"
                  />
                  <p className="text-xs text-slate-500">
                    Scan kode QRIS di atas menggunakan aplikasi bank atau e-wallet Anda.
                  </p>
                </div>
              )}
            </div>

            {/* Upload Proof Form */}
            {activeTx.status === 'Pending Payment' ? (
              <form onSubmit={handleUploadProof} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nama Pengirim
                    </label>
                    <input
                      type="text"
                      required
                      value={senderName}
                      onChange={(e) => setSenderName(e.target.value)}
                      placeholder="Nama pemilik rekening"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Bank / E-Wallet Pengirim
                    </label>
                    <input
                      type="text"
                      required
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder="BCA / Mandiri / GoPay"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unggah Bukti Transfer (JPG/PNG/WEBP, maks 5MB)
                  </label>
                  <label className="flex items-center justify-center gap-2 p-4 rounded-xl border-2 border-dashed border-slate-300 hover:border-[#2563EB] cursor-pointer text-xs font-semibold text-slate-600 bg-slate-50">
                    <Upload className="w-4 h-4 text-[#2563EB]" />
                    <span>{proofFile ? proofFile.name : 'Pilih file bukti pembayaran'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={uploadingProof || !proofFile}
                  className="w-full py-3 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-white text-sm font-bold transition-colors disabled:opacity-60 inline-flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {uploadingProof ? 'Mengunggah Bukti...' : 'Kirim Bukti Pembayaran'}
                </button>
                <p className="text-[11px] text-slate-500 text-center">
                  Paket aktif otomatis setelah tim admin memverifikasi mutasi pembayaran Anda.
                </p>
              </form>
            ) : (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                Bukti pembayaran telah diunggah dan berstatus <strong>{activeTx.status}</strong>.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
