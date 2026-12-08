import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { AdminConsoleView } from './components/AdminConsoleView';
import { AuthModal } from './components/AuthModal';
import { BookingModal } from './components/BookingModal';
import { CancelModal } from './components/CancelModal';
import { CourtScheduleView } from './components/CourtScheduleView';
import { Header, type ActiveTab } from './components/Header';
import { NewYearLedGarlandFrame, NewYearSnowfall } from './components/NewYearDecor';
import { NoShowReportModal } from './components/NoShowReportModal';
import { PartnerBoardView } from './components/PartnerBoardView';
import { ResidentPortalView } from './components/ResidentPortalView';
import { RulesView } from './components/RulesView';
import {
  api,
  ApiError,
  formatHourRange,
  getTodayIstanbulDateStr,
  type AuthStatusResponse,
} from './lib/api';
import { useCourtRealtime } from './lib/realtime';
import type {
  AuthSession,
  RealtimeEvent,
  ReservationItem,
  ScheduleResponse,
  ScheduleSlot,
  WeatherResponse,
} from './shared/types';

const VALID_TABS: ActiveTab[] = ['schedule', 'portal', 'partners', 'rules', 'admin'];

function getInitialActiveTab(): ActiveTab {
  try {
    const saved = window.sessionStorage.getItem('soyak_active_tab');
    if (saved && VALID_TABS.includes(saved as ActiveTab)) {
      return saved as ActiveTab;
    }
  } catch {
    // Ignore storage access restrictions
  }
  return 'schedule';
}

const NEW_YEAR_THEME_KEY = 'soyak_new_year_theme';

function getInitialNewYearTheme(): boolean {
  try {
    return window.localStorage.getItem(NEW_YEAR_THEME_KEY) !== 'false';
  } catch {
    return true;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>(getInitialActiveTab);
  const [newYearTheme, setNewYearTheme] = useState<boolean>(getInitialNewYearTheme);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authRestoring, setAuthRestoring] = useState<boolean>(true);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);

  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayIstanbulDateStr());
  const [schedule, setSchedule] = useState<ScheduleResponse | null>(null);
  const [scheduleLoading, setScheduleLoading] = useState<boolean>(true);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [weather, setWeather] = useState<WeatherResponse | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [pendingNoShowReport, setPendingNoShowReport] = useState<boolean>(false);
  const [noShowModalOpen, setNoShowModalOpen] = useState<boolean>(false);
  const [adminPendingNoShows, setAdminPendingNoShows] = useState<number>(0);
  const [bookingSlot, setBookingSlot] = useState<ScheduleSlot | null>(null);
  const [cancelTarget, setCancelTarget] = useState<{
    id: number;
    dateStr: string;
    hour: number;
    startMs: number;
    createdAtMs?: number;
  } | null>(null);

  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'warning' } | null>(null);
  const [portalRefreshTick, setPortalRefreshTick] = useState(0);

  const loadAuthStatus = useCallback(async () => {
    try {
      const status = await api.getAuthStatus();
      setAuthStatus(status);
    } catch {
      // Auth status is retried on next navigation or modal open
    }
  }, []);

  const loadSchedule = useCallback(
    async (dateOverride?: string) => {
      setScheduleLoading(true);
      setScheduleError(null);
      try {
        const targetDate = dateOverride ?? (selectedDate || undefined);
        const token = session?.role === 'resident' ? session.token : null;
        const data = await api.getSchedule(targetDate, token);
        setSchedule(data);
        if (!selectedDate) {
          setSelectedDate(data.dateStr);
        }
      } catch (err) {
        setScheduleError(
          err instanceof ApiError ? err.message : 'Kort programı yüklenirken hata oluştu.'
        );
      } finally {
        setScheduleLoading(false);
      }
    },
    [selectedDate, session]
  );

  useEffect(() => {
    try {
      window.sessionStorage.setItem('soyak_active_tab', activeTab);
    } catch {
      // Ignore storage access restrictions
    }
  }, [activeTab]);

  useEffect(() => {
    try {
      window.localStorage.setItem(NEW_YEAR_THEME_KEY, newYearTheme ? 'true' : 'false');
    } catch {
      // Ignore storage access restrictions
    }
  }, [newYearTheme]);

  useEffect(() => {
    loadAuthStatus();
    api
      .restoreSession()
      .then((res) => {
        if (res.session?.role === 'admin' && res.token) {
          setSession({
            role: 'admin',
            token: res.token,
          });
        } else if (res.session?.role === 'resident' && res.session.apartmentNo && res.token) {
          setSession({
            role: 'resident',
            apartmentNo: res.session.apartmentNo,
            token: res.token,
          });
        }
      })
      .catch(() => {
        // No active session cookie
      })
      .finally(() => {
        setAuthRestoring(false);
      });
  }, [loadAuthStatus]);

  useEffect(() => {
    loadSchedule();
    // Keep server clock / hour transitions aligned even without mutations
    const timer = setInterval(() => {
      loadSchedule();
    }, 60_000);
    return () => clearInterval(timer);
  }, [loadSchedule]);

  useEffect(() => {
    let active = true;
    const fetchWeather = () => {
      api
        .getWeather()
        .then((w) => {
          if (active) setWeather(w);
        })
        .catch(() => {
          // Non-blocking weather forecast
        });
    };
    fetchWeather();
    const timer = setInterval(fetchWeather, 15 * 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const refreshAdminNotifications = useCallback(() => {
    if (session?.role !== 'admin') {
      setAdminPendingNoShows(0);
      return;
    }
    api
      .getAdminNotifications(session.token)
      .then((res) => {
        setAdminPendingNoShows(res.pendingNoShowCount);
      })
      .catch(() => {
        // Non-blocking badge refresh
      });
  }, [session]);

  useEffect(() => {
    refreshAdminNotifications();
  }, [refreshAdminNotifications, portalRefreshTick]);

  const handleRealtimeEvent = useCallback(
    (event: RealtimeEvent) => {
      if (event.type === 'schedule:changed') {
        loadSchedule();
        setPortalRefreshTick((n) => n + 1);
        const isOwnAction =
          session?.role === 'resident' && session.apartmentNo === event.apartmentNo;
        if (!isOwnAction && (!selectedDate || event.dateStr === selectedDate)) {
          const actionLabel =
            event.action === 'booked'
              ? `Daire ${event.apartmentNo} tarafından rezerve edildi`
              : `Daire ${event.apartmentNo} rezervasyonunu iptal etti (saat açıldı)`;
          setToast({
            message: `${event.dateStr} · ${formatHourRange(event.hour)} ${actionLabel}.`,
            tone: 'success',
          });
        }
      } else if (event.type === 'apartment:changed') {
        loadSchedule();
        setPortalRefreshTick((n) => n + 1);
      } else if (event.type === 'directory:changed') {
        loadAuthStatus();
        setPortalRefreshTick((n) => n + 1);
      } else if (event.type === 'partner:changed') {
        setPortalRefreshTick((n) => n + 1);
      } else if (event.type === 'closure:changed') {
        loadSchedule();
        setPortalRefreshTick((n) => n + 1);
      } else if (event.type === 'noshows:changed') {
        setPortalRefreshTick((n) => n + 1);
      }
    },
    [loadAuthStatus, loadSchedule, selectedDate, session]
  );

  const handleReconnectSync = useCallback(() => {
    loadAuthStatus();
    loadSchedule();
    setPortalRefreshTick((n) => n + 1);
  }, [loadAuthStatus, loadSchedule]);

  useCourtRealtime({
    onEvent: handleRealtimeEvent,
    onReconnectSync: handleReconnectSync,
  });

  const handleSelectTab = (tab: ActiveTab) => {
    if (tab === 'admin' && session?.role === 'resident') {
      setActiveTab('schedule');
      return;
    }
    setActiveTab(tab);
  };

  const handleSelectDate = (dateStr: string) => {
    setSelectedDate(dateStr);
    loadSchedule(dateStr);
  };

  const handleRequestNoShowReport = () => {
    if (session?.role === 'resident') {
      setNoShowModalOpen(true);
      return;
    }
    setPendingNoShowReport(true);
    loadAuthStatus();
    setAuthModalOpen(true);
  };

  const handleAuthenticated = (newSession: AuthSession) => {
    setSession(newSession);
    if (newSession.role === 'resident' && activeTab === 'admin') {
      setActiveTab('schedule');
    }
    setToast({
      message:
        newSession.role === 'admin'
          ? 'Yönetici oturumu açıldı.'
          : `Daire ${newSession.apartmentNo} olarak giriş yapıldı.`,
      tone: 'success',
    });
    if (newSession.role === 'resident') {
      loadSchedule();
      if (pendingNoShowReport) {
        setPendingNoShowReport(false);
        setNoShowModalOpen(true);
      }
    } else {
      setPendingNoShowReport(false);
    }
  };

  const handleLogout = () => {
    api.logoutSession().catch(() => {});
    setSession(null);
    setNoShowModalOpen(false);
    setPendingNoShowReport(false);
    setAdminPendingNoShows(0);
    if (activeTab === 'admin') {
      setActiveTab('schedule');
    }
    setToast({ message: 'Oturum kapatıldı.', tone: 'success' });
    loadSchedule();
  };

  const handleSlotToCancel = (slot: ScheduleSlot) => {
    if (!slot.reservation) return;
    setCancelTarget({
      id: slot.reservation.id,
      dateStr: schedule?.dateStr || selectedDate,
      hour: slot.hour,
      startMs: slot.startMs,
      createdAtMs: slot.reservation.createdAtMs,
    });
  };

  const handleReservationToCancel = (res: ReservationItem) => {
    setCancelTarget({
      id: res.id,
      dateStr: res.dateStr,
      hour: res.hour,
      startMs: res.startMs,
      createdAtMs: res.createdAtMs,
    });
  };

  // Detect live conflict if another apartment reserved the slot while BookingModal is open
  const liveMatchingSlot =
    bookingSlot && schedule
      ? schedule.slots.find((s) => s.hour === bookingSlot.hour)
      : null;
  const reservedByOtherInModal =
    liveMatchingSlot?.reservation && !liveMatchingSlot.reservation.isOwn
      ? liveMatchingSlot.reservation.apartmentNo
      : null;

  const effectiveTab: ActiveTab =
    session?.role === 'resident' && activeTab === 'admin' ? 'schedule' : activeTab;

  const isHomeNewYear = effectiveTab === 'schedule' && newYearTheme;

  return (
    <div
      className={`min-h-screen flex flex-col relative transition-colors duration-300 ${
        isHomeNewYear
          ? 'bg-[#082119] bg-[radial-gradient(ellipse_at_top,_rgba(185,28,28,0.32),_rgba(20,83,45,0.45)_45%,_transparent_80%)] text-slate-900'
          : 'bg-slate-100/70 text-slate-900'
      }`}
    >
      {isHomeNewYear && (
        <>
          <NewYearSnowfall />
          <NewYearLedGarlandFrame />
        </>
      )}

      <Header
        activeTab={effectiveTab}
        onSelectTab={handleSelectTab}
        session={session}
        onOpenResidentLogin={() => {
          setPendingNoShowReport(false);
          loadAuthStatus();
          setAuthModalOpen(true);
        }}
        onLogout={handleLogout}
        adminPendingNoShows={adminPendingNoShows}
        isFestiveHome={isHomeNewYear}
      />

      <main
        className={`relative z-20 flex-1 max-w-7xl w-full mx-auto pt-4 sm:pt-7 pb-24 md:pb-8 ${
          isHomeNewYear ? 'px-5 sm:px-8 lg:px-10' : 'px-3 sm:px-6 lg:px-8'
        }`}
      >
        {toast && (
          <div
            role="status"
            className={`mb-4 sm:mb-6 px-4 py-3 rounded-2xl border flex items-center justify-between gap-3 text-xs font-medium ${
              toast.tone === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <div
                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                  toast.tone === 'warning' ? 'bg-amber-100' : 'bg-emerald-100'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              </div>
              <span>{toast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Bildirimi kapat"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-black/5 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {effectiveTab === 'schedule' && (
          <CourtScheduleView
            schedule={schedule}
            loading={scheduleLoading}
            error={scheduleError}
            weather={weather}
            selectedDate={selectedDate || schedule?.todayStr || getTodayIstanbulDateStr()}
            onSelectDate={handleSelectDate}
            session={session}
            onOpenResidentLogin={() => {
              setPendingNoShowReport(false);
              loadAuthStatus();
              setAuthModalOpen(true);
            }}
            onRequestNoShowReport={handleRequestNoShowReport}
            onSelectSlotToBook={(slot) => setBookingSlot(slot)}
            onSelectSlotToCancel={handleSlotToCancel}
            newYearTheme={newYearTheme}
            onToggleNewYearTheme={() => setNewYearTheme((prev) => !prev)}
          />
        )}

        {effectiveTab === 'portal' &&
          (authRestoring && !session ? (
            <div className="max-w-md mx-auto bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
              Oturum kontrol ediliyor...
            </div>
          ) : (
            <ResidentPortalView
              session={session}
              onOpenResidentLogin={() => {
                loadAuthStatus();
                setAuthModalOpen(true);
              }}
              onGoToSchedule={() => handleSelectTab('schedule')}
              onRequestCancel={handleReservationToCancel}
              refreshTrigger={portalRefreshTick}
            />
          ))}

        {effectiveTab === 'partners' && (
          <PartnerBoardView
            session={session}
            onOpenResidentLogin={() => {
              loadAuthStatus();
              setAuthModalOpen(true);
            }}
            refreshTrigger={portalRefreshTick}
          />
        )}

        {effectiveTab === 'rules' && <RulesView />}

        {effectiveTab === 'admin' &&
          (authRestoring && !session ? (
            <div className="max-w-md mx-auto bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
              Oturum kontrol ediliyor...
            </div>
          ) : (
            <AdminConsoleView
              session={session}
              adminSetupNeeded={authStatus?.adminSetupNeeded ?? false}
              onAuthenticated={handleAuthenticated}
              onRefreshAuthStatus={loadAuthStatus}
              refreshTrigger={portalRefreshTick}
            />
          ))}
      </main>

      <footer
        className={`hidden md:block relative z-20 border-t transition-colors duration-300 ${
          isHomeNewYear
            ? 'border-emerald-800/70 bg-[#09211b] text-emerald-100/80'
            : 'border-slate-200 bg-white text-slate-500'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <span>Soyak Siesta Tenis Kortu · Hafta içi 08:00 - 23:00 · Hafta sonu 10:00 - 23:00</span>
          <button
            type="button"
            onClick={() => handleSelectTab('rules')}
            className={`underline cursor-pointer ${
              isHomeNewYear
                ? 'text-amber-200 hover:text-amber-100'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Kullanım Esaslarını Görüntüle
          </button>
        </div>
      </footer>

      <AuthModal
        open={authModalOpen}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingNoShowReport(false);
        }}
        authStatus={authStatus}
        onAuthenticated={handleAuthenticated}
        onGoToAdmin={() => {
          setPendingNoShowReport(false);
          setActiveTab('admin');
        }}
        purposeHint={
          pendingNoShowReport
            ? 'Kullanılmayan rezervasyon bildirimi göndermek için daire girişi yapmalısınız.'
            : null
        }
      />

      {session?.role === 'resident' && session.apartmentNo && (
        <NoShowReportModal
          open={noShowModalOpen}
          apartmentNo={session.apartmentNo}
          token={session.token}
          todayStr={schedule?.todayStr}
          onClose={() => setNoShowModalOpen(false)}
          onReported={(message) => {
            setToast({ message, tone: 'success' });
            setPortalRefreshTick((n) => n + 1);
          }}
        />
      )}

      {session?.role === 'resident' && session.apartmentNo && (
        <BookingModal
          slot={bookingSlot}
          dateStr={schedule?.dateStr || selectedDate}
          nowMs={schedule?.nowMs ?? Date.now()}
          apartmentNo={session.apartmentNo}
          token={session.token}
          reservedByOtherApt={reservedByOtherInModal}
          onClose={() => setBookingSlot(null)}
          onBooked={(notice) => {
            setToast({ message: notice, tone: 'success' });
            loadSchedule();
            setPortalRefreshTick((n) => n + 1);
          }}
        />
      )}

      {session?.role === 'resident' && (
        <CancelModal
          target={cancelTarget}
          nowMs={schedule?.nowMs ?? Date.now()}
          lateCancelsThisMonth={schedule?.residentSummary?.lateCancelsThisMonth ?? 0}
          noShowsThisMonth={schedule?.residentSummary?.noShowsThisMonth ?? 0}
          token={session.token}
          onClose={() => setCancelTarget(null)}
          onCancelled={(message, isLate) => {
            setCancelTarget(null);
            setToast({ message, tone: isLate ? 'warning' : 'success' });
            loadSchedule();
            setPortalRefreshTick((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}
