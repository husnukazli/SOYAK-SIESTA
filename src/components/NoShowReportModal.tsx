import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Flag, X } from 'lucide-react';
import { api, ApiError, formatHourRange, formatTurkishDateFull, getTodayIstanbulDateStr } from '../lib/api';
import type { ScheduleSlot } from '../shared/types';

interface NoShowReportModalProps {
  open: boolean;
  apartmentNo: string;
  token: string;
  todayStr?: string;
  onClose: () => void;
  onReported: (message: string) => void;
}

export function NoShowReportModal({
  open,
  apartmentNo,
  token,
  todayStr,
  onClose,
  onReported,
}: NoShowReportModalProps) {
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reportableSlots, setReportableSlots] = useState<ScheduleSlot[]>([]);
  const [targetDateStr, setTargetDateStr] = useState<string>(todayStr || getTodayIstanbulDateStr());
  const [selectedHour, setSelectedHour] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const effectiveToday = todayStr || getTodayIstanbulDateStr();
    setLoadingSlots(true);
    setLoadError(null);
    setSubmitError(null);
    setNote('');

    api
      .getSchedule(effectiveToday, token)
      .then((sched) => {
        if (!active) return;
        setTargetDateStr(sched.todayStr || effectiveToday);
        const eligible = sched.slots
          .filter(
            (slot) =>
              Boolean(slot.reservation) &&
              !slot.reservation!.isOwn &&
              slot.startMs <= sched.nowMs
          )
          .sort((a, b) => {
            if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
            return b.hour - a.hour;
          });
        setReportableSlots(eligible);
        setSelectedHour(eligible[0]?.hour ?? null);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof ApiError
            ? err.message
            : 'Bugünkü rezervasyon bilgileri yüklenirken hata oluştu.'
        );
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });

    return () => {
      active = false;
    };
  }, [open, token, todayStr]);

  if (!open) return null;

  const selectedSlot = reportableSlots.find((s) => s.hour === selectedHour) ?? null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlot) {
      setSubmitError('Lütfen bildirmek istediğiniz rezervasyon saatini seçin.');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      await api.createNoShowReport(token, {
        dateStr: targetDateStr,
        hour: selectedSlot.hour,
        note: note.trim() || undefined,
      });
      onReported(
        `${formatHourRange(selectedSlot.hour)} (Daire ${selectedSlot.reservation!.apartmentNo}) için kullanılmayan rezervasyon ihbarınız yönetime iletildi.`
      );
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof ApiError ? err.message : 'İhbar gönderilirken bir hata oluştu.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="noshow-modal-title"
    >
      <div className="w-full sm:max-w-lg bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl shadow-xl overflow-hidden max-h-[92vh] overflow-y-auto">
        <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3 mb-1 sm:hidden" />

        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
              <Flag className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="noshow-modal-title" className="font-display text-base font-bold text-slate-900">
                Kullanılmayan Rezervasyon Bildir
              </h2>
              <p className="text-[11px] text-slate-500">
                Bildiren: Daire {apartmentNo} · {formatTurkishDateFull(targetDateStr)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Pencereyi kapat"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-xl hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4">
          <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-950 leading-relaxed">
            Rezerve edildiği halde başlangıç saati gelmesine rağmen kortun boş kaldığı veya kullanılmadığı durumları buradan site yönetimine bildirebilirsiniz.
          </div>

          {loadingSlots ? (
            <div className="p-6 text-center text-xs text-slate-500 border border-slate-200 rounded-2xl bg-slate-50">
              Bugünkü başlayan rezervasyonlar kontrol ediliyor...
            </div>
          ) : loadError ? (
            <div role="alert" className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{loadError}</span>
            </div>
          ) : reportableSlots.length === 0 ? (
            <div className="p-5 text-center space-y-2 border border-slate-200 rounded-2xl bg-slate-50">
              <div className="w-10 h-10 rounded-xl bg-slate-200 text-slate-600 flex items-center justify-center mx-auto">
                <Clock className="w-5 h-5" aria-hidden="true" />
              </div>
              <p className="text-xs sm:text-sm font-bold text-slate-900">
                Şu an ihbar edilebilecek aktif rezervasyon yok
              </p>
              <p className="text-xs text-slate-500 leading-relaxed">
                Yalnızca bugün başlangıç saati gelmiş ve başka bir daireye ait aktif rezervasyonlar için bildirim oluşturulabilir.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <span className="block text-xs font-semibold text-slate-700">
                  Kullanılmayan Rezervasyon Saati
                </span>
                <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                  {reportableSlots.map((slot) => {
                    const selected = slot.hour === selectedHour;
                    return (
                      <button
                        key={slot.hour}
                        type="button"
                        onClick={() => {
                          setSelectedHour(slot.hour);
                          setSubmitError(null);
                        }}
                        className={`w-full p-3.5 rounded-2xl border text-left transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                          selected
                            ? 'bg-amber-50 border-amber-500 ring-1 ring-amber-500 text-slate-900'
                            : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800'
                        }`}
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-bold text-slate-900">
                              {formatHourRange(slot.hour)}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                slot.isCurrent
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {slot.isCurrent ? 'Şu Anki Saat' : 'Süresi Doldu'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600">
                            Rezerve Eden:{' '}
                            <strong className="font-semibold text-rose-800">
                              Daire {slot.reservation!.apartmentNo}
                            </strong>{' '}
                            ·{' '}
                            {slot.reservation!.playType === 'solo_training'
                              ? 'Bireysel Antrenman'
                              : 'Eşli / Grup Maçı'}
                          </p>
                        </div>

                        <div
                          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                            selected
                              ? 'bg-amber-700 border-amber-700 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {selected && <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="noshow-note" className="block text-xs font-semibold text-slate-700">
                  Kısa Açıklama / Gözlem (Opsiyonel)
                </label>
                <textarea
                  id="noshow-note"
                  rows={2}
                  maxLength={300}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Örn: Saat 14:20 itibarıyla kort tamamen boş, kimse gelmedi."
                  className="w-full p-3 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-amber-600"
                />
              </div>
            </>
          )}

          {submitError && (
            <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">
              {submitError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              {reportableSlots.length === 0 ? 'Kapat' : 'Vazgeç'}
            </button>
            <button
              type="submit"
              disabled={submitting || loadingSlots || reportableSlots.length === 0 || !selectedSlot}
              className="min-h-[48px] px-4 py-2.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-50 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              {submitting ? 'Gönderiliyor...' : 'Yöneticiye İhbarı Gönder'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
