import { useState } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import {
  api,
  ApiError,
  formatHourRange,
  formatRemainingDuration,
  formatTurkishDateFull,
} from '../lib/api';
import { getCancelPolicyStatus } from '../shared/cancelPolicy';

interface CancelTarget {
  id: number;
  dateStr: string;
  hour: number;
  startMs: number;
  createdAtMs?: number;
}

interface CancelModalProps {
  target: CancelTarget | null;
  nowMs: number;
  lateCancelsThisMonth: number;
  noShowsThisMonth: number;
  token: string;
  onClose: () => void;
  onCancelled: (message: string, isLate: boolean) => void;
}

export function CancelModal({
  target,
  nowMs,
  lateCancelsThisMonth,
  noShowsThisMonth,
  token,
  onClose,
  onCancelled,
}: CancelModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!target) return null;

  const remainingMs = target.startMs - nowMs;
  const policy = getCancelPolicyStatus(target.startMs, target.createdAtMs, nowMs);
  const isAlreadyStarted = policy.isAlreadyStarted;
  const isLastMinuteNoShow = policy.isLastMinuteNoShow;
  const isLate = policy.isLate;
  const willTriggerLateBan = isLate && lateCancelsThisMonth >= 2;
  const willTriggerNoShowBan = isLastMinuteNoShow && noShowsThisMonth >= 1;

  const handleConfirm = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.cancelReservation(token, target.id);
      onCancelled(res.message, res.lateCancel);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('İptal işlemi sırasında bir hata oluştu.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-modal-title"
    >
      <div className="w-full sm:max-w-md bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl shadow-xl overflow-hidden max-h-[92vh] overflow-y-auto">
        <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3 mb-1 sm:hidden" />

        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-200">
          <h2 id="cancel-modal-title" className="font-display text-base font-bold text-slate-900">
            Rezervasyon İptali
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Pencereyi kapat"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-xl hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-1">
            <p className="text-sm font-bold text-slate-900">
              {formatTurkishDateFull(target.dateStr)}
            </p>
            <p className="font-mono text-xs font-semibold text-slate-700">{formatHourRange(target.hour)}</p>
            <p className="font-mono text-xs text-slate-500 pt-1">
              Başlangıca kalan süre: {formatRemainingDuration(remainingMs)}
            </p>
          </div>

          {isAlreadyStarted ? (
            <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-800">
              Başlangıç saati gelmiş veya geçmiş rezervasyonlar iptal edilemez.
            </div>
          ) : isLastMinuteNoShow ? (
            <div className="p-4 rounded-2xl border text-xs space-y-1.5 bg-red-50 border-red-200 text-red-900">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {willTriggerNoShowBan
                    ? 'Son 30 Dk İptali (No-Show) — 10 Gün Kısıtlama Uygulanacak'
                    : 'Son 30 Dakika İptali — No-Show Sayılacak'}
                </span>
              </div>
              <p className="leading-relaxed">
                {willTriggerNoShowBan
                  ? 'Başlangıca 30 dakikadan az kaldığı için bu işlem No-Show sayılır. Bu ay içinde zaten No-Show kaydınız bulunduğu için dairenize 10 gün rezervasyon kısıtlaması uygulanacaktır.'
                  : 'Başlangıca 30 dakikadan az kaldığı için geç iptal süresi sona ermiştir. Saat takvimden boşa düşer ancak işlem bu ayki No-Show sicilinize ilk uyarı olarak işlenir; aynı ay içinde tekrarı halinde 10 gün rezervasyon hakkı iptal edilir (haklar her ayın 1’inde sıfırlanır).'}
              </p>
            </div>
          ) : isLate ? (
            <div
              className={`p-4 rounded-2xl border text-xs space-y-1.5 ${
                willTriggerLateBan
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {willTriggerLateBan
                    ? 'Bu Ay 3. Geç İptal — 1 Haftalık (7 Gün) Kısıtlama Uygulanacak'
                    : `Geç İptal Uyarısı (Bu Ay ${lateCancelsThisMonth + 1}/2 · ${policy.cutoffHours} Saatten Az)`}
                </span>
              </div>
              <p className="leading-relaxed">
                {willTriggerLateBan
                  ? 'Bu ay içinde zaten 2 geç iptal uyarınız bulunuyor. Bu rezervasyonu şimdi iptal etmeniz halinde dairenize 1 haftalık (7 gün) rezervasyon hakkı iptali uygulanacaktır.'
                  : `Rezervasyon saatine ${policy.cutoffHours} saatten az (30 dakikadan fazla) süre kaldığı için bu işlem geç iptal sayılacaktır. Aynı ay içindeki ilk 2 geç iptalde uyarı verilir; 3. geç iptalde 1 hafta (7 gün) rezervasyon hakkı iptal edilir (haklar her ayın 1’inde sıfırlanır).`}
              </p>
            </div>
          ) : (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-900 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" aria-hidden="true" />
              <p className="leading-relaxed">
                {policy.bookedInsideGraceWindow
                  ? 'Son 3 saat içinde yapılan rezervasyonlarda tolerans süresi içinde olduğunuz için iptal işlemi cezasız yapılacaktır.'
                  : 'Başlangıç saatine 3 saatten fazla süre bulunduğu için iptal işlemi cezasız yapılacaktır.'}
              </p>
            </div>
          )}

          {error && (
            <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              Vazgeç
            </button>
            <button
              type="button"
              disabled={loading || isAlreadyStarted}
              onClick={handleConfirm}
              className={`min-h-[48px] px-5 py-2.5 text-xs font-semibold text-white rounded-xl transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer ${
                isLastMinuteNoShow || isLate
                  ? 'bg-red-700 hover:bg-red-800'
                  : 'bg-slate-900 hover:bg-slate-800'
              }`}
            >
              {loading
                ? 'İptal Ediliyor...'
                : isLastMinuteNoShow
                ? 'No-Show İptalini Onayla'
                : isLate
                ? 'Geç İptali Onayla'
                : 'İptal Et'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
