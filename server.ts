import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { WebSocket, WebSocketServer } from 'ws';
import {
  claimAdminPasscodeHash,
  constantTimeEqualStrings,
  db,
  decryptPasscodeForAdmin,
  encryptPasscodeForAdmin,
  generateReadablePasscode,
  getAllApartmentSummaries,
  getApartmentRuleContext,
  getApartmentSummary,
  getClockNow,
  getEnvAdminPasscode,
  getStoredAdminHash,
  hashPasscode,
  initDatabase,
  isAdminSetupNeeded,
  isPostgres,
  mapCourtClosureRow,
  mapNoShowReportRow,
  mapPartnerPostRow,
  mapPartnerReplyRow,
  mapPenaltyRow,
  mapReservationRow,
  parseCookies,
  type RawCourtClosureRow,
  type RawNoShowReportRow,
  type RawPartnerPostRow,
  type RawPartnerReplyRow,
  type RawPenaltyRow,
  type RawReservationRow,
  signSessionToken,
  sortApartmentNumbers,
  verifyPasscodeHash,
  verifySessionToken,
  withTransaction,
} from './src/server/db.ts';
import {
  COURT_CLOSE_HOUR,
  evaluateSlotEligibility,
  getCourtHoursLabelForDate,
  getCourtOpenHourForDate,
  getIstanbulClock,
  getIstanbulMonthStartMs,
  getSlotBoundsMs,
  isPrimeHour,
  isValidDateStr,
  LATE_CANCEL_BAN_DAYS,
  LATE_CANCEL_WARNING_LIMIT,
  MAX_BOOKING_DAYS_AHEAD,
  NO_SHOW_BAN_DAYS,
  NO_SHOW_WARNING_LIMIT,
  pad2,
  shiftDateStr,
  VIOLATION_BAN_DAYS,
} from './src/server/rules.ts';
import { getCancelPolicyStatus } from './src/shared/cancelPolicy.ts';
import {
  describeWmoCode,
  KARSIYAKA_OPEN_METEO_URL,
  parseOpenMeteoPayload,
} from './src/shared/weather.ts';
import type {
  AdminOverviewResponse,
  AuthSession,
  BackupApartmentRecord,
  BackupPartnerPostRecord,
  BackupPartnerReplyRecord,
  ClosureReasonType,
  CourtClosureItem,
  NoShowReportItem,
  NoShowReportStatus,
  PartnerBoardResponse,
  PartnerFormat,
  PartnerPostStatus,
  PartnerReplyItem,
  PenaltyItem,
  PlayType,
  RealtimeEvent,
  ReservationItem,
  ResidentPortalResponse,
  ScheduleResponse,
  ScheduleSlot,
  SystemBackupPayload,
  WeatherDailyItem,
  WeatherHourlySlot,
  WeatherResponse,
} from './src/shared/types.ts';

interface AuthenticatedRequest extends Request {
  session?: Omit<AuthSession, 'token'>;
}

const SESSION_COOKIE = 'soyak_session';
const RESIDENT_REMEMBER_COOKIE = 'soyak_resident_session';
const RESIDENT_REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const RESIDENT_REMEMBER_MAX_AGE_SEC = 30 * 24 * 60 * 60;
const ADMIN_REMEMBER_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const ADMIN_REMEMBER_MAX_AGE_SEC = 7 * 24 * 60 * 60;

function buildSessionCookieHeader(
  name: string,
  value: string,
  maxAgeSec?: number
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
    'Path=/',
  ];
  if (typeof maxAgeSec === 'number') {
    parts.push(`Max-Age=${maxAgeSec}`);
  }
  return parts.join('; ');
}

function setActiveSessionCookies(
  res: Response,
  token: string,
  maxAgeSec?: number
): void {
  res.setHeader('Set-Cookie', [
    buildSessionCookieHeader(SESSION_COOKIE, token, maxAgeSec),
    buildSessionCookieHeader(RESIDENT_REMEMBER_COOKIE, '', 0),
  ]);
}

function clearAllSessionCookies(res: Response): void {
  res.setHeader('Set-Cookie', [
    buildSessionCookieHeader(SESSION_COOKIE, '', 0),
    buildSessionCookieHeader(RESIDENT_REMEMBER_COOKIE, '', 0),
  ]);
}

function hasSameOriginOrAjaxHeader(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
  if (origin && host) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return false;
}

function parseBearerSession(req: Request): Omit<AuthSession, 'token'> | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  return verifySessionToken(token);
}

function requireAuth(role?: 'resident' | 'admin') {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const session = parseBearerSession(req);
    if (!session) {
      res.status(401).json({ error: 'Oturum geçersiz veya süresi dolmuş. Lütfen tekrar giriş yapın.' });
      return;
    }
    if (role && session.role !== role) {
      res.status(403).json({ error: 'Bu işlem için yetkiniz bulunmamaktadır.' });
      return;
    }
    req.session = session;
    next();
  };
}

function isUniqueConstraintError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const pgCode = 'code' in err ? (err as { code?: unknown }).code : undefined;
  if (pgCode === '23505') return true;
  if (err instanceof Error && err.message.includes('UNIQUE constraint failed')) return true;
  return false;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isEmailNotificationsConfigured(): boolean {
  return Boolean(
    process.env.RESEND_API_KEY?.trim() && process.env.ADMIN_NOTIFICATION_EMAIL?.trim()
  );
}

interface EmailAttachment {
  filename: string;
  content: string; // base64
}

async function sendAdminEmail(params: {
  subject: string;
  textBody: string;
  htmlBody: string;
  attachments?: EmailAttachment[];
}): Promise<{ ok: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const toEmail = process.env.ADMIN_NOTIFICATION_EMAIL?.trim();
  if (!apiKey || !toEmail) {
    return {
      ok: false,
      error: 'RESEND_API_KEY veya ADMIN_NOTIFICATION_EMAIL ortam değişkeni tanımlı değil.',
    };
  }

  const fromEmail =
    process.env.MAIL_FROM?.trim() || 'Soyak Siesta Tenis <onboarding@resend.dev>';

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        subject: params.subject,
        text: params.textBody,
        html: params.htmlBody,
        ...(params.attachments && params.attachments.length > 0
          ? { attachments: params.attachments }
          : {}),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.warn(`Admin email failed (${res.status}):`, errBody.slice(0, 300));
      let detail = `Resend HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(errBody) as { message?: string };
        if (parsed?.message) detail = parsed.message;
      } catch {
        if (errBody) detail = errBody.slice(0, 180);
      }
      return { ok: false, error: detail };
    }
    return { ok: true };
  } catch (err) {
    const msg = (err as Error)?.message || 'E-posta gönderim hatası';
    console.warn('Admin email error:', msg);
    return { ok: false, error: msg };
  }
}

async function sendAdminNoShowEmail(report: NoShowReportItem): Promise<boolean> {
  const hourRange = `${pad2(report.hour)}:00 - ${pad2(report.hour + 1)}:00`;
  const subject = `[Soyak Siesta Tenis] Kullanılmayan Rezervasyon Bildirimi · Daire ${report.reportedApartmentNo}`;
  const noteText = report.note || 'Ek açıklama girilmedi.';
  const textBody = [
    'Soyak Siesta Tenis Kortu - Kullanılmayan Rezervasyon Bildirimi',
    `Tarih: ${report.dateStr}`,
    `Saat: ${hourRange}`,
    `Rezervasyon Sahibi: Daire ${report.reportedApartmentNo}`,
    `Bildiren: Daire ${report.reporterApartmentNo}`,
    `Not: ${noteText}`,
    '',
    'Detayları incelemek için Yönetim Paneli -> Bildirimler bölümünü açabilirsiniz.',
  ].join('\n');

  const htmlBody = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.5;">
      <h2 style="margin-bottom: 8px;">Kullanılmayan Rezervasyon Bildirimi</h2>
      <p style="margin: 4px 0;"><strong>Tarih:</strong> ${escapeHtml(report.dateStr)}</p>
      <p style="margin: 4px 0;"><strong>Saat Dilimi:</strong> ${escapeHtml(hourRange)}</p>
      <p style="margin: 4px 0;"><strong>Rezervasyon Sahibi:</strong> Daire ${escapeHtml(report.reportedApartmentNo)}</p>
      <p style="margin: 4px 0;"><strong>Bildiren:</strong> Daire ${escapeHtml(report.reporterApartmentNo)}</p>
      <p style="margin: 4px 0;"><strong>Açıklama:</strong> ${escapeHtml(noteText)}</p>
    </div>
  `;

  const result = await sendAdminEmail({ subject, textBody, htmlBody });
  return result.ok;
}

async function sendAdminReservationCreatedEmail(
  reservation: ReservationItem,
  primeOverrideUsed: boolean
): Promise<void> {
  if (!isEmailNotificationsConfigured()) return;
  const hourRange = `${pad2(reservation.hour)}:00 - ${pad2(reservation.hour + 1)}:00`;
  const playLabel =
    reservation.playType === 'solo_training' ? 'Bireysel Antrenman' : 'Eşli / Grup Maçı';
  const subject = `[Soyak Siesta Tenis] Yeni Rezervasyon · Daire ${reservation.apartmentNo} (${reservation.dateStr} ${pad2(reservation.hour)}:00)`;
  const textBody = [
    'Soyak Siesta Tenis Kortu - Yeni Rezervasyon Bildirimi',
    `Daire: Daire ${reservation.apartmentNo}`,
    `Tarih: ${reservation.dateStr}`,
    `Saat: ${hourRange}`,
    `Kullanım Türü: ${playLabel}`,
    ...(primeOverrideUsed ? ['Not: 15:00 sonrası boş kalan yoğun saat dilimi kullanıldı.'] : []),
  ].join('\n');

  const htmlBody = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.5;">
      <h2 style="margin-bottom: 8px; color: #065f46;">Yeni Kort Rezervasyonu</h2>
      <p style="margin: 4px 0;"><strong>Daire:</strong> Daire ${escapeHtml(reservation.apartmentNo)}</p>
      <p style="margin: 4px 0;"><strong>Tarih:</strong> ${escapeHtml(reservation.dateStr)}</p>
      <p style="margin: 4px 0;"><strong>Saat Dilimi:</strong> ${escapeHtml(hourRange)}</p>
      <p style="margin: 4px 0;"><strong>Kullanım Türü:</strong> ${escapeHtml(playLabel)}</p>
      ${
        primeOverrideUsed
          ? '<p style="margin: 6px 0; color: #0369a1;"><strong>Not:</strong> 15:00 sonrası boş kalan yoğun saat dilimi kullanıldı.</p>'
          : ''
      }
    </div>
  `;

  await sendAdminEmail({ subject, textBody, htmlBody });
}

async function sendAdminReservationCancelledEmail(params: {
  apartmentNo: string;
  dateStr: string;
  hour: number;
  lateCancel: boolean;
  penaltyType: 'late_cancellation' | 'no_show' | null;
  penaltyAction: 'warning' | 'ban_7d' | 'ban_10d' | null;
  banUntilMs: number | null;
  message: string;
}): Promise<void> {
  if (!isEmailNotificationsConfigured()) return;
  const hourRange = `${pad2(params.hour)}:00 - ${pad2(params.hour + 1)}:00`;
  const banLabel = params.banUntilMs ? getIstanbulClock(params.banUntilMs).label : null;
  const isNoShow = params.penaltyType === 'no_show';

  const subject = isNoShow
    ? `[Soyak Siesta Tenis] SON 30 DK İPTAL / NO-SHOW (${
        params.penaltyAction === 'ban_10d' ? '10 Gün Kısıtlama' : 'Uyarı'
      }) · Daire ${params.apartmentNo}`
    : params.lateCancel
    ? `[Soyak Siesta Tenis] GEÇ İPTAL (${
        params.penaltyAction === 'ban_7d' ? '1 Hafta Kısıtlama' : 'Uyarı'
      }) · Daire ${params.apartmentNo}`
    : `[Soyak Siesta Tenis] Rezervasyon İptali · Daire ${params.apartmentNo} (${params.dateStr} ${pad2(
        params.hour
      )}:00)`;

  const statusText = isNoShow
    ? params.penaltyAction === 'ban_10d'
      ? 'Son 30 Dakika İptali (No-Show) — 10 Gün Rezervasyon Kısıtlaması Uygulandı'
      : 'Son 30 Dakika İptali (No-Show) — Bu Ay İlk Uyarı Verildi'
    : params.lateCancel
    ? params.penaltyAction === 'ban_7d'
      ? 'Geç İptal — 1 Hafta (7 Gün) Rezervasyon Kısıtlaması Uygulandı'
      : 'Geç İptal — Bu Ay Uyarı Verildi'
    : 'Cezasız İptal';

  const titleLabel = isNoShow
    ? 'Son 30 Dakika İptali (No-Show)'
    : params.lateCancel
    ? 'Geç İptal Bildirimi'
    : 'Rezervasyon İptali';

  const textBody = [
    `Soyak Siesta Tenis Kortu - ${titleLabel}`,
    `Daire: Daire ${params.apartmentNo}`,
    `Tarih: ${params.dateStr}`,
    `Saat: ${hourRange}`,
    `Durum: ${statusText}`,
    ...(banLabel ? [`Kısıtlama Bitiş: ${banLabel}`] : []),
    `Detay: ${params.message}`,
  ].join('\n');

  const headingColor = isNoShow ? '#9f1239' : params.lateCancel ? '#b91c1c' : '#334155';
  const htmlBody = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.5;">
      <h2 style="margin-bottom: 8px; color: ${headingColor};">${
        isNoShow
          ? 'Son 30 Dakika İptali (No-Show İşlemi)'
          : params.lateCancel
          ? 'Geç İptal Bildirimi'
          : 'Rezervasyon İptali (Cezasız)'
      }</h2>
      <p style="margin: 4px 0;"><strong>Daire:</strong> Daire ${escapeHtml(params.apartmentNo)}</p>
      <p style="margin: 4px 0;"><strong>Tarih:</strong> ${escapeHtml(params.dateStr)}</p>
      <p style="margin: 4px 0;"><strong>Saat Dilimi:</strong> ${escapeHtml(hourRange)}</p>
      <p style="margin: 4px 0;"><strong>Durum:</strong> ${escapeHtml(statusText)}</p>
      ${
        banLabel
          ? `<p style="margin: 4px 0; color: #b91c1c;"><strong>Kısıtlama Bitiş:</strong> ${escapeHtml(banLabel)}</p>`
          : ''
      }
      <p style="margin: 4px 0;"><strong>Detay:</strong> ${escapeHtml(params.message)}</p>
    </div>
  `;

  await sendAdminEmail({ subject, textBody, htmlBody });
}

async function sendAdminBackupEmail(
  backup: SystemBackupPayload,
  dateStr: string,
  triggerLabel: string
): Promise<{ ok: boolean; error?: string }> {
  const fileName = `soyak-siesta-yedek-${dateStr}.json`;
  const jsonContent = JSON.stringify(backup, null, 2);
  const base64Content = Buffer.from(jsonContent, 'utf8').toString('base64');

  const aptCount = backup.data.apartments.length;
  const resCount = backup.data.reservations.length;
  const penCount = backup.data.penalties.length;
  const postCount = backup.data.partnerPosts.length;
  const closureCount = backup.data.courtClosures?.length ?? 0;
  const noShowCount = backup.data.noShowReports?.length ?? 0;

  const subject = `[Soyak Siesta Tenis] Sistem Yedeği (JSON) · ${dateStr}`;
  const textBody = [
    `Soyak Siesta Tenis Kortu - ${triggerLabel}`,
    `Tarih / Saat: ${backup.exportedAtLabel}`,
    `Veritabanı: ${backup.sourceDatabase === 'postgres' ? 'PostgreSQL (Kalıcı)' : 'SQLite'}`,
    '',
    `Kayıtlı Daire: ${aptCount}`,
    `Rezervasyon: ${resCount}`,
    `İhlal / Ceza: ${penCount}`,
    `Oyun Arkadaşı İlanı: ${postCount}`,
    `Kort Kapatma: ${closureCount}`,
    `İhbar: ${noShowCount}`,
    '',
    `Tam sistem yedeği (${fileName}) e-posta ekinde yer almaktadır.`,
    'Gerektiğinde Yönetim Paneli -> Arşiv (PDF) ve Sistem Yedeği (JSON) -> JSON Yedekten Yükle adımından geri yükleyebilirsiniz.',
  ].join('\n');

  const htmlBody = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.55;">
      <h2 style="margin-bottom: 8px; color: #065f46;">Soyak Siesta Tenis · ${escapeHtml(triggerLabel)}</h2>
      <p style="margin: 4px 0;"><strong>Oluşturulma:</strong> ${escapeHtml(backup.exportedAtLabel)}</p>
      <p style="margin: 4px 0;"><strong>Veritabanı:</strong> ${
        backup.sourceDatabase === 'postgres' ? 'PostgreSQL (Kalıcı)' : 'SQLite'
      }</p>
      <ul style="margin: 10px 0; padding-left: 18px;">
        <li><strong>Kayıtlı Daire:</strong> ${aptCount}</li>
        <li><strong>Rezervasyon:</strong> ${resCount}</li>
        <li><strong>İhlal / Ceza:</strong> ${penCount}</li>
        <li><strong>Oyun Arkadaşı İlanı:</strong> ${postCount}</li>
        <li><strong>Kort Kapatma:</strong> ${closureCount}</li>
        <li><strong>Kullanılmayan Rezervasyon Bildirimi:</strong> ${noShowCount}</li>
      </ul>
      <p style="margin: 8px 0; font-size: 13px; color: #475569;">
        Tam sistem yedeği ekteki <strong>${escapeHtml(fileName)}</strong> dosyasında yer almaktadır.
      </p>
    </div>
  `;

  return sendAdminEmail({
    subject,
    textBody,
    htmlBody,
    attachments: [{ filename: fileName, content: base64Content }],
  });
}

async function startServer() {
  await initDatabase();
  console.log(`Database initialized (${isPostgres ? 'PostgreSQL' : 'SQLite local'})`);
  if (process.env.NODE_ENV === 'production' && !isPostgres) {
    console.warn(
      'UYARI: DATABASE_URL tanımlı olmadığı için geçici yerel SQLite kullanılıyor. Render güncellemelerinde veriler sıfırlanabilir; kalıcı kayıt için DATABASE_URL bağlayın.'
    );
  }

  const app = express();
  const standardJsonParser = express.json({ limit: '100kb' });
  const restoreJsonParser = express.json({ limit: '5mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/admin/restore') {
      restoreJsonParser(req, res, next);
    } else {
      standardJsonParser(req, res, next);
    }
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  const aliveMap = new WeakMap<WebSocket, boolean>();

  function broadcastEvent(event: RealtimeEvent) {
    const serialized = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  }

  wss.on('connection', (ws) => {
    aliveMap.set(ws, true);
    ws.on('pong', () => {
      aliveMap.set(ws, true);
    });
    const welcome: RealtimeEvent = {
      type: 'connected',
      activeConnections: wss.clients.size,
      nowMs: Date.now(),
    };
    ws.send(JSON.stringify(welcome));
  });

  const heartbeatInterval = setInterval(() => {
    for (const client of wss.clients) {
      if (aliveMap.get(client) === false) {
        client.terminate();
        continue;
      }
      aliveMap.set(client, false);
      client.ping();
    }
  }, 30_000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  // Ultra-lightweight ping for uptime monitors (GET / HEAD)
  app.get('/api/ping', (_req, res) => {
    void maybeTriggerDailyBackupCheck();
    res.status(200).json({ ok: true });
  });

  // Health check
  app.get('/api/health', async (_req, res) => {
    try {
      await db.queryOne('SELECT 1 as ok');
      res.json({ ok: true, database: isPostgres ? 'postgres' : 'sqlite' });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  // Auth status & apartment directory (never exposes password hashes)
  app.get('/api/auth/status', async (_req, res) => {
    try {
      const [setupNeeded, summaries] = await Promise.all([
        isAdminSetupNeeded(),
        getAllApartmentSummaries(),
      ]);
      const apartments = summaries.map((a) => ({
        apartmentNo: a.apartmentNo,
        residentLabel: a.residentLabel,
        hasPassword: a.hasPassword,
      }));
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        adminSetupNeeded: setupNeeded,
        apartments,
      });
    } catch (err) {
      console.error('Auth status error:', err);
      res.status(500).json({ error: 'Durum bilgisi alınamadı.' });
    }
  });

  // Verify current Bearer session or restore HttpOnly cookie session (both resident & admin)
  app.get('/api/auth/me', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const bearer = parseBearerSession(req);
      if (bearer) {
        res.json({ session: bearer });
        return;
      }

      const cookies = parseCookies(req.headers.cookie);
      const cookieToken = cookies[SESSION_COOKIE] || cookies[RESIDENT_REMEMBER_COOKIE];
      if (!cookieToken) {
        res.status(401).json({ error: 'Aktif oturum bulunamadı.' });
        return;
      }

      const parsed = verifySessionToken(cookieToken);
      if (!parsed) {
        clearAllSessionCookies(res);
        res.status(401).json({ error: 'Aktif oturum bulunamadı.' });
        return;
      }

      if (parsed.role === 'admin') {
        const hasAdminConfigured = Boolean(getEnvAdminPasscode() || (await getStoredAdminHash()));
        if (!hasAdminConfigured) {
          clearAllSessionCookies(res);
          res.status(401).json({ error: 'Aktif oturum geçersiz.' });
          return;
        }
        res.json({ session: { role: 'admin' }, token: cookieToken });
        return;
      }

      if (parsed.role !== 'resident' || !parsed.apartmentNo) {
        clearAllSessionCookies(res);
        res.status(401).json({ error: 'Aktif oturum bulunamadı.' });
        return;
      }

      const row = await db.queryOne<{ apartment_no: string; password_hash: string | null }>(
        'SELECT apartment_no, password_hash FROM apartments WHERE apartment_no = ?',
        [parsed.apartmentNo]
      );
      if (!row || !row.password_hash) {
        clearAllSessionCookies(res);
        res.status(401).json({ error: 'Aktif oturum geçersiz.' });
        return;
      }

      res.json({ session: parsed, token: cookieToken });
    } catch (err) {
      console.error('Auth me error:', err);
      res.status(500).json({ error: 'Oturum doğrulanamadı.' });
    }
  });

  // Clear session cookies on explicit logout
  app.post('/api/auth/logout', (req, res) => {
    if (!hasSameOriginOrAjaxHeader(req)) {
      res.status(403).json({ error: 'Geçersiz istek kaynağı.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    clearAllSessionCookies(res);
    res.json({ ok: true });
  });

  // One-time inline admin passcode setup when process.env.ADMIN_PASSCODE is unset
  app.post('/api/auth/admin/setup', async (req, res) => {
    try {
      if (getEnvAdminPasscode() || (await getStoredAdminHash())) {
        res.status(409).json({
          error: 'Yönetici şifresi zaten tanımlanmış. Lütfen giriş yapın.',
        });
        return;
      }
      const rawPasscode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
      if (rawPasscode.length < 6 || rawPasscode.length > 64) {
        res.status(400).json({
          error: 'Yönetici şifresi en az 6, en fazla 64 karakter olmalıdır.',
        });
        return;
      }

      const hash = hashPasscode(rawPasscode);
      const claimed = await claimAdminPasscodeHash(hash);

      if (!claimed) {
        res.status(409).json({
          error: 'Yönetici şifresi zaten tanımlanmış.',
        });
        return;
      }

      const token = signSessionToken({ role: 'admin' });
      setActiveSessionCookies(res, token);
      res.json({ token, role: 'admin' });
    } catch (err) {
      console.error('Admin setup error:', err);
      res.status(500).json({ error: 'Yönetici kurulumu sırasında hata oluştu.' });
    }
  });

  // Admin login (+ session or 7-day persistent HttpOnly cookie)
  app.post('/api/auth/admin/login', async (req, res) => {
    try {
      const rawPasscode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
      const rememberMe = req.body?.rememberMe === true;
      if (!rawPasscode) {
        res.status(400).json({ error: 'Lütfen yönetici şifresini girin.' });
        return;
      }

      const envPasscode = getEnvAdminPasscode();
      let valid = false;
      if (envPasscode) {
        valid = constantTimeEqualStrings(rawPasscode, envPasscode);
      } else {
        const storedHash = await getStoredAdminHash();
        if (!storedHash) {
          res.status(400).json({ error: 'Henüz yönetici şifresi oluşturulmamış.' });
          return;
        }
        valid = verifyPasscodeHash(rawPasscode, storedHash);
      }

      if (!valid) {
        res.status(401).json({ error: 'Yönetici şifresi hatalı.' });
        return;
      }

      const token = signSessionToken(
        { role: 'admin' },
        rememberMe ? ADMIN_REMEMBER_TTL_MS : undefined
      );
      setActiveSessionCookies(res, token, rememberMe ? ADMIN_REMEMBER_MAX_AGE_SEC : undefined);
      res.json({ token, role: 'admin' });
    } catch (err) {
      console.error('Admin login error:', err);
      res.status(500).json({ error: 'Giriş sırasında hata oluştu.' });
    }
  });

  // Resident login by apartment number + assigned password (+ session or 30-day HttpOnly cookie)
  app.post('/api/auth/resident/login', async (req, res) => {
    try {
      const apartmentNo =
        typeof req.body?.apartmentNo === 'string' ? req.body.apartmentNo.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      const rememberMe = req.body?.rememberMe === true;

      if (!apartmentNo || !password) {
        res.status(400).json({ error: 'Daire numarası ve şifre gereklidir.' });
        return;
      }

      const row = await db.queryOne<{ apartment_no: string; password_hash: string | null }>(
        'SELECT apartment_no, password_hash FROM apartments WHERE apartment_no = ?',
        [apartmentNo]
      );

      if (!row) {
        res.status(401).json({ error: 'Daire numarası veya şifre hatalı.' });
        return;
      }

      if (!row.password_hash) {
        res.status(403).json({
          error:
            'Bu daireye henüz şifre tahsis edilmemiş. Lütfen site yönetiminden şifrenizi talep edin.',
        });
        return;
      }

      if (!verifyPasscodeHash(password, row.password_hash)) {
        res.status(401).json({ error: 'Daire numarası veya şifre hatalı.' });
        return;
      }

      const token = signSessionToken(
        { role: 'resident', apartmentNo: row.apartment_no },
        rememberMe ? RESIDENT_REMEMBER_TTL_MS : undefined
      );

      setActiveSessionCookies(
        res,
        token,
        rememberMe ? RESIDENT_REMEMBER_MAX_AGE_SEC : undefined
      );

      res.json({ token, role: 'resident', apartmentNo: row.apartment_no });
    } catch (err) {
      console.error('Resident login error:', err);
      res.status(500).json({ error: 'Giriş sırasında hata oluştu.' });
    }
  });

  // Public + authenticated daily court schedule
  app.get('/api/schedule', async (req, res) => {
    try {
      maybeTriggerDailyBackupCheck();
      const clock = getClockNow();
      const requestedDate =
        typeof req.query.date === 'string' && isValidDateStr(req.query.date)
          ? req.query.date
          : clock.dateStr;

      const minDate = clock.dateStr;
      const maxDate = shiftDateStr(clock.dateStr, MAX_BOOKING_DAYS_AHEAD);
      const dateStr =
        requestedDate < minDate || requestedDate > maxDate ? clock.dateStr : requestedDate;

      const session = parseBearerSession(req);
      const viewerAptNo = session?.role === 'resident' ? session.apartmentNo : null;
      const aptContext = viewerAptNo
        ? await getApartmentRuleContext(viewerAptNo, dateStr, clock.nowMs)
        : null;

      const [dayReservations, dayClosures] = await Promise.all([
        db.queryAll<RawReservationRow>(
          "SELECT * FROM reservations WHERE date_str = ? AND status = 'active'",
          [dateStr]
        ),
        db.queryAll<RawCourtClosureRow>(
          'SELECT * FROM court_closures WHERE date_str = ? ORDER BY hour ASC',
          [dateStr]
        ),
      ]);

      const byHour = new Map<number, ReturnType<typeof mapReservationRow>>();
      for (const row of dayReservations) {
        const mapped = mapReservationRow(row);
        byHour.set(mapped.hour, mapped);
      }

      const closureByHour = new Map<number, CourtClosureItem>();
      for (const row of dayClosures) {
        const mapped = mapCourtClosureRow(row);
        closureByHour.set(mapped.hour, mapped);
      }

      const todayRows =
        dateStr === clock.dateStr
          ? dayReservations
          : await db.queryAll<RawReservationRow>(
              "SELECT * FROM reservations WHERE date_str = ? AND status = 'active'",
              [clock.dateStr]
            );
      const currentSlotRow = todayRows.find((r) => Number(r.hour) === clock.hour);
      const currentClosureRow =
        dateStr === clock.dateStr
          ? closureByHour.get(clock.hour) || null
          : await db
              .queryOne<RawCourtClosureRow>(
                'SELECT * FROM court_closures WHERE date_str = ? AND hour = ?',
                [clock.dateStr, clock.hour]
              )
              .then((r) => (r ? mapCourtClosureRow(r) : null));
      const todayOpenHour = getCourtOpenHourForDate(clock.dateStr);
      const isOperational = clock.hour >= todayOpenHour && clock.hour < COURT_CLOSE_HOUR;

      const selectedOpenHour = getCourtOpenHourForDate(dateStr);
      const slots: ScheduleSlot[] = [];
      for (let h = selectedOpenHour; h < COURT_CLOSE_HOUR; h++) {
        const { startMs, endMs } = getSlotBoundsMs(dateStr, h);
        const resItem = byHour.get(h) || null;
        const slotClosure = closureByHour.get(h) || null;
        const isPast = endMs <= clock.nowMs + 5 * 60 * 1000;
        const isCurrent = dateStr === clock.dateStr && h === clock.hour;

        const eligibility = aptContext
          ? evaluateSlotEligibility({
              clock,
              targetDateStr: dateStr,
              hour: h,
              slotReserved: Boolean(resItem),
              closure: slotClosure
                ? { reasonType: slotClosure.reasonType, reasonText: slotClosure.reasonText }
                : null,
              apt: aptContext,
            })
          : null;

        slots.push({
          hour: h,
          label: `${pad2(h)}:00 - ${pad2(h + 1)}:00`,
          primeTime: isPrimeHour(h),
          startMs,
          endMs,
          isPast,
          isCurrent,
          reservation: resItem
            ? {
                id: resItem.id,
                apartmentNo: resItem.apartmentNo,
                playType: resItem.playType,
                isOwn: viewerAptNo === resItem.apartmentNo,
                createdAtMs: resItem.createdAtMs,
              }
            : null,
          closure: slotClosure
            ? {
                id: slotClosure.id,
                reasonType: slotClosure.reasonType,
                reasonText: slotClosure.reasonText,
              }
            : null,
          eligibility,
        });
      }

      const payload: ScheduleResponse = {
        dateStr,
        todayStr: clock.dateStr,
        nowMs: clock.nowMs,
        nowIstanbulLabel: clock.label,
        nowHour: clock.hour,
        courtStatus: {
          currentHour: clock.hour,
          currentHourLabel: isOperational
            ? `${pad2(clock.hour)}:00 - ${pad2(clock.hour + 1)}:00`
            : `Kort Kapalı (${getCourtHoursLabelForDate(clock.dateStr)})`,
          isOperational,
          reservedBy: currentSlotRow ? currentSlotRow.apartment_no : null,
          playType: currentSlotRow ? currentSlotRow.play_type : null,
          walkInAvailable: isOperational && !currentSlotRow && !currentClosureRow,
          closure: currentClosureRow
            ? {
                reasonType: currentClosureRow.reasonType,
                reasonText: currentClosureRow.reasonText,
              }
            : null,
        },
        slots,
        residentSummary: aptContext ? aptContext.summary : null,
      };

      res.json(payload);
    } catch (err) {
      console.error('Schedule fetch error:', err);
      res.status(500).json({ error: 'Kort programı yüklenemedi.' });
    }
  });

  // Resident personal portal (active booking, history, penalties)
  app.get('/api/resident/portal', requireAuth('resident'), async (req: AuthenticatedRequest, res) => {
    try {
      const apartmentNo = req.session!.apartmentNo!;
      const clock = getClockNow();
      const apartment = await getApartmentSummary(apartmentNo, clock.nowMs);
      if (!apartment) {
        res.status(404).json({ error: 'Daire kaydı bulunamadı.' });
        return;
      }

      const [reservationRows, penaltyRows] = await Promise.all([
        db.queryAll<RawReservationRow>(
          'SELECT * FROM reservations WHERE apartment_no = ? ORDER BY start_ms DESC LIMIT 50',
          [apartmentNo]
        ),
        db.queryAll<RawPenaltyRow>(
          'SELECT * FROM penalties WHERE apartment_no = ? ORDER BY created_at_ms DESC LIMIT 50',
          [apartmentNo]
        ),
      ]);

      const payload: ResidentPortalResponse = {
        apartment,
        reservations: reservationRows.map(mapReservationRow),
        penalties: penaltyRows.map(mapPenaltyRow),
        nowMs: clock.nowMs,
      };
      res.json(payload);
    } catch (err) {
      console.error('Resident portal error:', err);
      res.status(500).json({ error: 'Daire bilgileri yüklenemedi.' });
    }
  });

  // Create reservation (enforces all court regulation rules inside an atomic transaction)
  app.post('/api/reservations', requireAuth('resident'), async (req: AuthenticatedRequest, res) => {
    const apartmentNo = req.session!.apartmentNo!;
    const dateStr = typeof req.body?.dateStr === 'string' ? req.body.dateStr.trim() : '';
    const hour = Number(req.body?.hour);
    const playType: PlayType =
      req.body?.playType === 'solo_training' ? 'solo_training' : 'match';
    const residentConfirmed = req.body?.residentConfirmed === true;

    if (!isValidDateStr(dateStr)) {
      res.status(400).json({ error: 'Geçersiz tarih formatı.' });
      return;
    }
    const openHour = getCourtOpenHourForDate(dateStr);
    if (!Number.isInteger(hour) || hour < openHour || hour >= COURT_CLOSE_HOUR) {
      res.status(400).json({
        error: `Geçersiz saat seçimi (${getCourtHoursLabelForDate(dateStr)}).`,
      });
      return;
    }
    if (!residentConfirmed) {
      res.status(400).json({
        error:
          'Kortu kullanan kişilerden en az birinin ilgili daire sakini olduğunu onaylamanız gerekir.',
      });
      return;
    }

    const clock = getClockNow();

    try {
      const created = await withTransaction(async (tx) => {
        const aptCtx = await getApartmentRuleContext(apartmentNo, dateStr, clock.nowMs, tx);
        if (!aptCtx) {
          throw { status: 404, message: 'Daire kaydı bulunamadı.' };
        }

        const [existingSlot, closureRow] = await Promise.all([
          tx.queryOne<{ id: number | string }>(
            "SELECT id FROM reservations WHERE date_str = ? AND hour = ? AND status = 'active'",
            [dateStr, hour]
          ),
          tx.queryOne<RawCourtClosureRow>(
            'SELECT * FROM court_closures WHERE date_str = ? AND hour = ?',
            [dateStr, hour]
          ),
        ]);

        const slotClosure = closureRow ? mapCourtClosureRow(closureRow) : null;

        const eligibility = evaluateSlotEligibility({
          clock,
          targetDateStr: dateStr,
          hour,
          slotReserved: Boolean(existingSlot),
          closure: slotClosure
            ? { reasonType: slotClosure.reasonType, reasonText: slotClosure.reasonText }
            : null,
          apt: aptCtx,
          playType,
        });

        if (!eligibility.bookable) {
          throw {
            status: 400,
            message: eligibility.reason || 'Bu saat dilimi için rezervasyon yapılamaz.',
          };
        }

        const { startMs, endMs } = getSlotBoundsMs(dateStr, hour);
        const insertedId = await tx.insertReturningId(
          `INSERT INTO reservations
           (apartment_no, date_str, hour, start_ms, end_ms, play_type, status, created_at_ms, cancelled_at_ms, late_cancel)
           VALUES (?, ?, ?, ?, ?, ?, 'active', ?, NULL, 0)`,
          [apartmentNo, dateStr, hour, startMs, endMs, playType, clock.nowMs]
        );

        const row = await tx.queryOne<RawReservationRow>(
          'SELECT * FROM reservations WHERE id = ?',
          [insertedId]
        );
        if (!row) {
          throw { status: 500, message: 'Rezervasyon okunamadı.' };
        }

        return {
          reservation: mapReservationRow(row),
          primeOverrideUsed: eligibility.primeOverrideUsed,
        };
      });

      broadcastEvent({
        type: 'schedule:changed',
        action: 'booked',
        dateStr,
        hour,
        apartmentNo,
        reservationId: created.reservation.id,
      });

      void sendAdminReservationCreatedEmail(created.reservation, created.primeOverrideUsed);

      res.status(201).json(created);
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'status' in err && 'message' in err) {
        const typed = err as { status: number; message: string };
        res.status(typed.status).json({ error: typed.message });
        return;
      }
      if (isUniqueConstraintError(err)) {
        res.status(409).json({ error: 'Bu saat dilimi az önce başka bir daire tarafından rezerve edildi.' });
        return;
      }
      console.error('Reservation create error:', err);
      res.status(500).json({ error: 'Rezervasyon oluşturulurken bir hata oluştu.' });
    }
  });

  // Cancel reservation (enforces 3-hour / 1-hour late-booking cutoff & 15-day repeat late cancellation 1-week ban)
  app.post('/api/reservations/:id/cancel', requireAuth('resident'), async (req: AuthenticatedRequest, res) => {
    const apartmentNo = req.session!.apartmentNo!;
    const resId = Number(req.params.id);
    if (!Number.isInteger(resId) || resId <= 0) {
      res.status(400).json({ error: 'Geçersiz rezervasyon numarası.' });
      return;
    }

    const clock = getClockNow();

    try {
      const outcome = await withTransaction(async (tx) => {
        const row = await tx.queryOne<RawReservationRow>(
          'SELECT * FROM reservations WHERE id = ?',
          [resId]
        );

        if (!row) {
          throw { status: 404, message: 'Rezervasyon bulunamadı.' };
        }
        if (row.apartment_no !== apartmentNo) {
          throw { status: 403, message: 'Yalnızca kendi dairenize ait rezervasyonu iptal edebilirsiniz.' };
        }
        if (row.status !== 'active') {
          throw { status: 400, message: 'Bu rezervasyon zaten iptal edilmiş.' };
        }

        const startMs = Number(row.start_ms);
        const createdAtMs = Number(row.created_at_ms);
        const slotHour = Number(row.hour);
        const cancelPolicy = getCancelPolicyStatus(startMs, createdAtMs, clock.nowMs);
        if (cancelPolicy.isAlreadyStarted) {
          throw {
            status: 400,
            message: 'Başlangıç saati geçmiş veya başlamış bir rezervasyon iptal edilemez.',
          };
        }

        const isLate = cancelPolicy.isLate;
        const isLastMinuteNoShow = cancelPolicy.isLastMinuteNoShow;

        if (!isLate && !isLastMinuteNoShow) {
          await tx.execute(
            "UPDATE reservations SET status = 'cancelled_ontime', cancelled_at_ms = ?, late_cancel = 0 WHERE id = ?",
            [clock.nowMs, resId]
          );

          return {
            lateCancel: false,
            penaltyType: null as 'late_cancellation' | 'no_show' | null,
            penaltyAction: null as 'warning' | 'ban_7d' | 'ban_10d' | null,
            banUntilMs: null as number | null,
            message: cancelPolicy.bookedInsideGraceWindow
              ? 'Rezervasyon son dakika tolerans süresi içinde cezasız olarak iptal edildi.'
              : 'Rezervasyon 3 saatten uzun süre kala cezasız olarak iptal edildi.',
            cancelledReservation: { dateStr: row.date_str, hour: slotHour },
          };
        }

        if (isLastMinuteNoShow) {
          const monthStartMs = getIstanbulMonthStartMs(clock.nowMs);
          const priorNoShowRow = await tx.queryOne<{ cnt: number | string }>(
            "SELECT COUNT(*) as cnt FROM penalties WHERE apartment_no = ? AND type = 'no_show' AND created_at_ms >= ?",
            [apartmentNo, monthStartMs]
          );
          const priorCount = Number(priorNoShowRow?.cnt ?? 0);
          const isRepeat = priorCount >= NO_SHOW_WARNING_LIMIT;
          const action: 'warning' | 'ban_10d' = isRepeat ? 'ban_10d' : 'warning';
          const note = isRepeat
            ? `Başlangıca 30 dakikadan az kala iptal / No-Show tekrarı (${row.date_str} ${pad2(
                slotHour
              )}:00). Aynı takvim ayı içinde tekrarlandığı için 10 günlük rezervasyon hakkı iptali uygulandı.`
            : `Başlangıca 30 dakikadan az kala iptal edildiği için No-Show sayıldı (${
                row.date_str
              } ${pad2(
                slotHour
              )}:00). Bu ay içindeki ilk No-Show için uyarı verildi; aynı ay içinde tekrarı halinde 10 gün rezervasyon hakkı iptal edilecektir.`;

          await tx.execute(
            "UPDATE reservations SET status = 'cancelled_late', cancelled_at_ms = ?, late_cancel = 1 WHERE id = ?",
            [clock.nowMs, resId]
          );

          await tx.execute(
            `INSERT INTO penalties (apartment_no, type, action, reservation_id, note, fee_amount, created_at_ms)
             VALUES (?, 'no_show', ?, ?, ?, NULL, ?)`,
            [apartmentNo, action, resId, note, clock.nowMs]
          );

          let banUntilMs: number | null = null;
          if (isRepeat) {
            banUntilMs = clock.nowMs + NO_SHOW_BAN_DAYS * 24 * 60 * 60 * 1000;
            const aptRow = await tx.queryOne<{ ban_until_ms: number | string | null }>(
              'SELECT ban_until_ms FROM apartments WHERE apartment_no = ?',
              [apartmentNo]
            );
            const prevBan =
              aptRow?.ban_until_ms !== null && aptRow?.ban_until_ms !== undefined
                ? Number(aptRow.ban_until_ms)
                : 0;
            const effectiveBanUntil = Math.max(prevBan, banUntilMs);
            await tx.execute(
              'UPDATE apartments SET ban_until_ms = ?, ban_reason = ? WHERE apartment_no = ?',
              [
                effectiveBanUntil,
                'Aynı ay içinde tekrarlanan No-Show / son 30 dk iptali (10 gün)',
                apartmentNo,
              ]
            );
            banUntilMs = effectiveBanUntil;
          }

          return {
            lateCancel: true,
            penaltyType: 'no_show' as const,
            penaltyAction: action,
            banUntilMs,
            message: note,
            cancelledReservation: { dateStr: row.date_str, hour: slotHour },
          };
        }

        const monthStartMs = getIstanbulMonthStartMs(clock.nowMs);
        const priorLateCountRow = await tx.queryOne<{ cnt: number | string }>(
          "SELECT COUNT(*) as cnt FROM penalties WHERE apartment_no = ? AND type = 'late_cancellation' AND created_at_ms >= ?",
          [apartmentNo, monthStartMs]
        );

        const priorLateCount = Number(priorLateCountRow?.cnt ?? 0);
        const isRepeat = priorLateCount >= LATE_CANCEL_WARNING_LIMIT;
        const action: 'warning' | 'ban_7d' = isRepeat ? 'ban_7d' : 'warning';
        const warningNumber = priorLateCount + 1;
        const note = isRepeat
          ? `Aynı takvim ayı içinde 3. geç iptal (${row.date_str} ${pad2(
              slotHour
            )}:00). 1 haftalık (7 gün) rezervasyon hakkı iptali uygulandı.`
          : `Bu takvim ayı içinde ${warningNumber}. geç iptal (${row.date_str} ${pad2(
              slotHour
            )}:00). Uyarı verildi (${warningNumber}/${LATE_CANCEL_WARNING_LIMIT}); aynı ay içinde 3. geç iptalde 1 hafta rezervasyon hakkı iptal edilecektir.`;

        await tx.execute(
          "UPDATE reservations SET status = 'cancelled_late', cancelled_at_ms = ?, late_cancel = 1 WHERE id = ?",
          [clock.nowMs, resId]
        );

        await tx.execute(
          `INSERT INTO penalties (apartment_no, type, action, reservation_id, note, fee_amount, created_at_ms)
           VALUES (?, 'late_cancellation', ?, ?, ?, NULL, ?)`,
          [apartmentNo, action, resId, note, clock.nowMs]
        );

        let banUntilMs: number | null = null;
        if (isRepeat) {
          banUntilMs = clock.nowMs + LATE_CANCEL_BAN_DAYS * 24 * 60 * 60 * 1000;
          const aptRow = await tx.queryOne<{ ban_until_ms: number | string | null }>(
            'SELECT ban_until_ms FROM apartments WHERE apartment_no = ?',
            [apartmentNo]
          );
          const prevBan =
            aptRow?.ban_until_ms !== null && aptRow?.ban_until_ms !== undefined
              ? Number(aptRow.ban_until_ms)
              : 0;
          const effectiveBanUntil = Math.max(prevBan, banUntilMs);
          await tx.execute(
            'UPDATE apartments SET ban_until_ms = ?, ban_reason = ? WHERE apartment_no = ?',
            [effectiveBanUntil, 'Aynı ay içinde 3. geç iptal cezası (1 hafta)', apartmentNo]
          );
          banUntilMs = effectiveBanUntil;
        }

        return {
          lateCancel: true,
          penaltyType: 'late_cancellation' as const,
          penaltyAction: action,
          banUntilMs,
          message: note,
          cancelledReservation: { dateStr: row.date_str, hour: slotHour },
        };
      });

      if (outcome.cancelledReservation) {
        broadcastEvent({
          type: 'schedule:changed',
          action: 'cancelled',
          dateStr: outcome.cancelledReservation.dateStr,
          hour: outcome.cancelledReservation.hour,
          apartmentNo,
          reservationId: resId,
        });
      }
      if (outcome.lateCancel) {
        broadcastEvent({ type: 'apartment:changed', apartmentNo });
      }

      if (outcome.cancelledReservation) {
        void sendAdminReservationCancelledEmail({
          apartmentNo,
          dateStr: outcome.cancelledReservation.dateStr,
          hour: outcome.cancelledReservation.hour,
          lateCancel: outcome.lateCancel,
          penaltyType: outcome.penaltyType,
          penaltyAction: outcome.penaltyAction,
          banUntilMs: outcome.banUntilMs,
          message: outcome.message,
        });
      }

      res.json({
        lateCancel: outcome.lateCancel,
        penaltyType: outcome.penaltyType,
        penaltyAction: outcome.penaltyAction,
        banUntilMs: outcome.banUntilMs,
        message: outcome.message,
      });
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'status' in err && 'message' in err) {
        const typed = err as { status: number; message: string };
        res.status(typed.status).json({ error: typed.message });
        return;
      }
      console.error('Cancel error:', err);
      res.status(500).json({ error: 'İptal işlemi sırasında hata oluştu.' });
    }
  });

  // --- ADMIN ROUTES ---

  app.get('/api/admin/notifications', requireAuth('admin'), async (_req, res) => {
    try {
      const row = await db.queryOne<{ cnt: number | string }>(
        "SELECT COUNT(*) as cnt FROM no_show_reports WHERE status = 'pending'"
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ pendingNoShowCount: Number(row?.cnt ?? 0) });
    } catch (err) {
      console.error('Admin notifications error:', err);
      res.status(500).json({ error: 'Bildirim sayısı alınamadı.' });
    }
  });

  app.get('/api/admin/overview', requireAuth('admin'), async (_req, res) => {
    try {
      const clock = getClockNow();
      const [apartments, reservationRows, penaltyRows, closureRows, noShowRows] =
        await Promise.all([
          getAllApartmentSummaries(clock.nowMs, { includePasscodes: true }),
          db.queryAll<RawReservationRow>('SELECT * FROM reservations ORDER BY start_ms DESC LIMIT 1500'),
          db.queryAll<RawPenaltyRow>('SELECT * FROM penalties ORDER BY created_at_ms DESC LIMIT 1500'),
          db.queryAll<RawCourtClosureRow>(
            'SELECT * FROM court_closures ORDER BY date_str DESC, hour ASC LIMIT 1000'
          ),
          db.queryAll<RawNoShowReportRow>(
            'SELECT * FROM no_show_reports ORDER BY created_at_ms DESC LIMIT 500'
          ),
        ]);

      const noShowReports = noShowRows.map(mapNoShowReportRow);
      const pendingNoShowCount = noShowReports.filter((r) => r.status === 'pending').length;

      const payload: AdminOverviewResponse = {
        apartments,
        reservations: reservationRows.map(mapReservationRow),
        penalties: penaltyRows.map(mapPenaltyRow),
        closures: closureRows.map(mapCourtClosureRow),
        noShowReports,
        pendingNoShowCount,
        emailNotificationsConfigured: isEmailNotificationsConfigured(),
        nowMs: clock.nowMs,
        todayStr: clock.dateStr,
        databaseMode: isPostgres ? 'postgres' : 'sqlite',
      };
      res.json(payload);
    } catch (err) {
      console.error('Admin overview error:', err);
      res.status(500).json({ error: 'Yönetim verileri yüklenemedi.' });
    }
  });

  async function buildSystemBackupPayload(): Promise<SystemBackupPayload> {
    const clock = getClockNow();
    const [aptRows, resRows, penRows, postRows, replyRows, closureRows, noShowRows] =
      await Promise.all([
        db.queryAll<{
          apartment_no: string;
          resident_label: string;
          password_hash: string | null;
          password_encrypted: string | null;
          ban_until_ms: number | string | null;
          ban_reason: string | null;
          created_at_ms: number | string;
        }>(
          'SELECT apartment_no, resident_label, password_hash, password_encrypted, ban_until_ms, ban_reason, created_at_ms FROM apartments'
        ),
        db.queryAll<RawReservationRow>('SELECT * FROM reservations ORDER BY id ASC'),
        db.queryAll<RawPenaltyRow>('SELECT * FROM penalties ORDER BY id ASC'),
        db.queryAll<RawPartnerPostRow>('SELECT * FROM partner_posts ORDER BY id ASC'),
        db.queryAll<RawPartnerReplyRow>('SELECT * FROM partner_replies ORDER BY id ASC'),
        db.queryAll<RawCourtClosureRow>('SELECT * FROM court_closures ORDER BY id ASC'),
        db.queryAll<RawNoShowReportRow>('SELECT * FROM no_show_reports ORDER BY id ASC'),
      ]);

    const apartments: BackupApartmentRecord[] = aptRows
      .sort((a, b) => sortApartmentNumbers(a.apartment_no, b.apartment_no))
      .map((row) => {
        const decrypted = decryptPasscodeForAdmin(row.password_encrypted);
        return {
          apartmentNo: row.apartment_no,
          residentLabel: row.resident_label,
          passcode: decrypted,
          passwordHash: decrypted ? null : row.password_hash,
          banUntilMs: row.ban_until_ms !== null ? Number(row.ban_until_ms) : null,
          banReason: row.ban_reason,
          createdAtMs: Number(row.created_at_ms),
        };
      });

    const partnerPosts: BackupPartnerPostRecord[] = postRows.map((p) => ({
      id: Number(p.id),
      apartmentNo: p.apartment_no,
      nickname: p.nickname,
      skillLevel: Number(p.skill_level),
      sessionFormat: p.session_format,
      dateStr: p.date_str,
      startHour: Number(p.start_hour),
      endHour: Number(p.end_hour),
      note: p.note,
      status: p.status,
      createdAtMs: Number(p.created_at_ms),
    }));

    const partnerReplies: BackupPartnerReplyRecord[] = replyRows.map((r) => ({
      id: Number(r.id),
      postId: Number(r.post_id),
      apartmentNo: r.apartment_no,
      nickname: r.nickname,
      message: r.message,
      createdAtMs: Number(r.created_at_ms),
    }));

    return {
      version: 1,
      app: 'soyaksiestatenis',
      exportedAtMs: clock.nowMs,
      exportedAtLabel: clock.label,
      sourceDatabase: isPostgres ? 'postgres' : 'sqlite',
      data: {
        apartments,
        reservations: resRows.map(mapReservationRow),
        penalties: penRows.map(mapPenaltyRow),
        partnerPosts,
        partnerReplies,
        courtClosures: closureRows.map(mapCourtClosureRow),
        noShowReports: noShowRows.map(mapNoShowReportRow),
      },
    };
  }

  async function saveSettingValue(key: string, value: string): Promise<void> {
    if (isPostgres) {
      await db.execute(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
        [key, value]
      );
    } else {
      await db.execute('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value]);
    }
  }

  let dailyBackupCheckInFlight = false;
  let lastVerifiedBackupDateStr: string | null = null;

  async function runDailyBackupEmailIfDue(): Promise<void> {
    if (!isEmailNotificationsConfigured() || dailyBackupCheckInFlight) return;
    const clock = getClockNow();
    if (lastVerifiedBackupDateStr === clock.dateStr) return;

    dailyBackupCheckInFlight = true;
    try {
      const row = await db.queryOne<{ value: string }>(
        "SELECT value FROM settings WHERE key = 'last_daily_backup_email_date'"
      );
      const lastSentDate = row?.value?.trim() || null;

      if (lastSentDate === clock.dateStr) {
        lastVerifiedBackupDateStr = clock.dateStr;
        return;
      }

      // First run after enabling during daytime: anchor to today so first automatic send triggers at 00:00 TSİ
      if (!lastSentDate && clock.hour > 0) {
        await saveSettingValue('last_daily_backup_email_date', clock.dateStr);
        lastVerifiedBackupDateStr = clock.dateStr;
        return;
      }

      const backup = await buildSystemBackupPayload();
      const result = await sendAdminBackupEmail(
        backup,
        clock.dateStr,
        'Otomatik Gece Yarısı Sistem Yedeği (00:00 TSİ)'
      );
      if (result.ok) {
        await saveSettingValue('last_daily_backup_email_date', clock.dateStr);
        lastVerifiedBackupDateStr = clock.dateStr;
        console.log(`Daily JSON backup email sent for ${clock.dateStr}.`);
      } else {
        console.warn(`Daily JSON backup email failed for ${clock.dateStr}:`, result.error);
      }
    } catch (err) {
      console.warn('Daily backup email check error:', (err as Error)?.message);
    } finally {
      dailyBackupCheckInFlight = false;
    }
  }

  function maybeTriggerDailyBackupCheck(): void {
    if (!isEmailNotificationsConfigured()) return;
    const clock = getClockNow();
    if (lastVerifiedBackupDateStr === clock.dateStr) return;
    void runDailyBackupEmailIfDue();
  }

  // Send a test notification email (Admin only)
  app.post('/api/admin/test-email', requireAuth('admin'), async (_req, res) => {
    try {
      const clock = getClockNow();
      const result = await sendAdminEmail({
        subject: '[Soyak Siesta Tenis] Test E-postası · Bildirim Sistemi Aktif',
        textBody: [
          'Soyak Siesta Tenis Kortu - Test E-postası',
          `Gönderim Zamanı: ${clock.label}`,
          `Veritabanı: ${isPostgres ? 'PostgreSQL (Kalıcı)' : 'Yerel SQLite'}`,
          '',
          'Bu mesajı görüyorsanız Resend e-posta bildirimleri başarıyla çalışıyor demektir.',
          'Aktif bildirimler: Yeni rezervasyonlar, iptaller, geç iptaller, kullanılmayan rezervasyon bildirimleri ve her gece 00:00 (TSİ) tam JSON yedeği.',
        ].join('\n'),
        htmlBody: `
          <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.55;">
            <h2 style="margin-bottom: 8px; color: #065f46;">Soyak Siesta Tenis · Test E-postası</h2>
            <p style="margin: 4px 0;"><strong>Gönderim Zamanı:</strong> ${escapeHtml(clock.label)}</p>
            <p style="margin: 4px 0;"><strong>Veritabanı:</strong> ${
              isPostgres ? 'PostgreSQL (Kalıcı)' : 'Yerel SQLite'
            }</p>
            <p style="margin: 10px 0;">
              Bu mesajı aldıysanız Resend e-posta altyapısı başarıyla çalışıyor demektir.
            </p>
            <p style="margin: 4px 0; font-size: 13px; color: #475569;">
              <strong>Aktif bildirimler:</strong> Yeni rezervasyon, iptal, geç iptal, kullanılmayan rezervasyon bildirimi ve her gece 00:00 (TSİ) tam JSON yedeği.
            </p>
          </div>
        `,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Test e-postası gönderilemedi.' });
        return;
      }
      res.json({
        ok: true,
        message: 'Test e-postası başarıyla gönderildi. Gelen kutunuzu (ve gerekirse Spam klasörünü) kontrol edin.',
      });
    } catch (err) {
      console.error('Admin test email error:', err);
      res.status(500).json({ error: 'Test e-postası gönderilirken hata oluştu.' });
    }
  });

  // Manually send full JSON backup email now (Admin only)
  app.post('/api/admin/backup-email', requireAuth('admin'), async (_req, res) => {
    try {
      const clock = getClockNow();
      const backup = await buildSystemBackupPayload();
      const result = await sendAdminBackupEmail(backup, clock.dateStr, 'Manuel Sistem Yedeği');
      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Yedek e-postası gönderilemedi.' });
        return;
      }
      res.json({
        ok: true,
        message: `Tam JSON yedeği (${backup.data.apartments.length} daire, ${backup.data.reservations.length} rezervasyon) e-posta olarak gönderildi.`,
      });
    } catch (err) {
      console.error('Admin backup email error:', err);
      res.status(500).json({ error: 'Yedek e-postası gönderilirken hata oluştu.' });
    }
  });

  // Full system JSON backup export (Admin only — excludes admin_passcode_hash & cipher secrets)
  app.get('/api/admin/backup', requireAuth('admin'), async (_req, res) => {
    try {
      const backup = await buildSystemBackupPayload();
      res.json(backup);
    } catch (err) {
      console.error('Admin backup export error:', err);
      res.status(500).json({ error: 'Sistem yedeği oluşturulamadı.' });
    }
  });

  // Full system JSON backup restore (Admin only — transactional)
  app.post('/api/admin/restore', requireAuth('admin'), async (req, res) => {
    try {
      const body = req.body as Partial<SystemBackupPayload> | undefined;
      if (!body || body.version !== 1 || !body.data || typeof body.data !== 'object') {
        res.status(400).json({ error: 'Geçersiz yedek dosyası formatı.' });
        return;
      }

      const rawData = body.data as Record<string, unknown>;
      const rawApts = Array.isArray(rawData.apartments) ? rawData.apartments : null;
      const rawRes = Array.isArray(rawData.reservations) ? rawData.reservations : [];
      const rawPen = Array.isArray(rawData.penalties) ? rawData.penalties : [];
      const rawPosts = Array.isArray(rawData.partnerPosts) ? rawData.partnerPosts : [];
      const rawReplies = Array.isArray(rawData.partnerReplies) ? rawData.partnerReplies : [];
      const rawClosures = Array.isArray(rawData.courtClosures) ? rawData.courtClosures : [];
      const rawNoShows = Array.isArray(rawData.noShowReports) ? rawData.noShowReports : [];

      if (!rawApts || rawApts.length > 5000 || rawRes.length > 50000 || rawPen.length > 50000) {
        res.status(400).json({ error: 'Yedek dosyası içeriği geçersiz veya sınırları aşıyor.' });
        return;
      }

      const aptRegex = /^[A-Za-z0-9ğüşıöçĞÜŞİÖÇ./\-\s]+$/;
      const cleanApts: {
        apartmentNo: string;
        residentLabel: string;
        passwordHash: string | null;
        passwordEncrypted: string | null;
        banUntilMs: number | null;
        banReason: string | null;
        createdAtMs: number;
      }[] = [];
      const aptSet = new Set<string>();

      for (const item of rawApts) {
        if (!item || typeof item !== 'object') {
          res.status(400).json({ error: 'Yedek dosyasında bozuk daire kaydı var.' });
          return;
        }
        const rec = item as Partial<BackupApartmentRecord>;
        const apartmentNo = typeof rec.apartmentNo === 'string' ? rec.apartmentNo.trim() : '';
        if (!apartmentNo || apartmentNo.length > 24 || !aptRegex.test(apartmentNo) || aptSet.has(apartmentNo)) {
          res.status(400).json({ error: `Geçersiz veya mükerrer daire numarası: ${apartmentNo || '?'}` });
          return;
        }
        aptSet.add(apartmentNo);
        const residentLabel =
          typeof rec.residentLabel === 'string' && rec.residentLabel.trim()
            ? rec.residentLabel.trim().slice(0, 64)
            : `Daire ${apartmentNo}`;
        const passcode =
          typeof rec.passcode === 'string' && rec.passcode.trim().length >= 4 && rec.passcode.trim().length <= 64
            ? rec.passcode.trim()
            : null;
        const fallbackHash =
          !passcode && typeof rec.passwordHash === 'string' && /^[a-f0-9]+:[a-f0-9]+$/i.test(rec.passwordHash)
            ? rec.passwordHash
            : null;

        cleanApts.push({
          apartmentNo,
          residentLabel,
          passwordHash: passcode ? hashPasscode(passcode) : fallbackHash,
          passwordEncrypted: passcode ? encryptPasscodeForAdmin(passcode) : null,
          banUntilMs:
            typeof rec.banUntilMs === 'number' && Number.isFinite(rec.banUntilMs) ? rec.banUntilMs : null,
          banReason: typeof rec.banReason === 'string' ? rec.banReason.slice(0, 300) : null,
          createdAtMs:
            typeof rec.createdAtMs === 'number' && Number.isFinite(rec.createdAtMs)
              ? rec.createdAtMs
              : Date.now(),
        });
      }

      const cleanRes: ReservationItem[] = [];
      const resIdSet = new Set<number>();
      for (const item of rawRes) {
        if (!item || typeof item !== 'object') continue;
        const r = item as Partial<ReservationItem>;
        const id = Number(r.id);
        const apartmentNo = typeof r.apartmentNo === 'string' ? r.apartmentNo.trim() : '';
        const dateStr = typeof r.dateStr === 'string' ? r.dateStr.trim() : '';
        const hour = Number(r.hour);
        if (
          !Number.isInteger(id) ||
          id <= 0 ||
          resIdSet.has(id) ||
          !aptSet.has(apartmentNo) ||
          !isValidDateStr(dateStr) ||
          !Number.isInteger(hour) ||
          hour < 7 ||
          hour >= COURT_CLOSE_HOUR ||
          (r.playType !== 'match' && r.playType !== 'solo_training') ||
          (r.status !== 'active' && r.status !== 'cancelled_ontime' && r.status !== 'cancelled_late')
        ) {
          res.status(400).json({ error: 'Yedek dosyasında geçersiz rezervasyon kaydı tespit edildi.' });
          return;
        }
        resIdSet.add(id);
        const bounds = getSlotBoundsMs(dateStr, hour);
        cleanRes.push({
          id,
          apartmentNo,
          dateStr,
          hour,
          startMs: typeof r.startMs === 'number' && Number.isFinite(r.startMs) ? r.startMs : bounds.startMs,
          endMs: typeof r.endMs === 'number' && Number.isFinite(r.endMs) ? r.endMs : bounds.endMs,
          playType: r.playType,
          status: r.status,
          createdAtMs:
            typeof r.createdAtMs === 'number' && Number.isFinite(r.createdAtMs)
              ? r.createdAtMs
              : Date.now(),
          cancelledAtMs:
            typeof r.cancelledAtMs === 'number' && Number.isFinite(r.cancelledAtMs)
              ? r.cancelledAtMs
              : null,
          lateCancel: Boolean(r.lateCancel),
        });
      }

      const cleanPen: PenaltyItem[] = [];
      const penIdSet = new Set<number>();
      for (const item of rawPen) {
        if (!item || typeof item !== 'object') continue;
        const p = item as Partial<PenaltyItem>;
        const id = Number(p.id);
        const apartmentNo = typeof p.apartmentNo === 'string' ? p.apartmentNo.trim() : '';
        if (
          !Number.isInteger(id) ||
          id <= 0 ||
          penIdSet.has(id) ||
          !aptSet.has(apartmentNo) ||
          (p.type !== 'late_cancellation' &&
            p.type !== 'no_show' &&
            p.type !== 'non_resident_violation') ||
          (p.action !== 'warning' &&
            p.action !== 'ban_7d' &&
            p.action !== 'ban_10d' &&
            p.action !== 'ban_30d')
        ) {
          res.status(400).json({ error: 'Yedek dosyasında geçersiz ihlal/ceza kaydı tespit edildi.' });
          return;
        }
        penIdSet.add(id);
        const linkedResId =
          p.reservationId !== null && p.reservationId !== undefined && resIdSet.has(Number(p.reservationId))
            ? Number(p.reservationId)
            : null;
        cleanPen.push({
          id,
          apartmentNo,
          type: p.type,
          action: p.action,
          reservationId: linkedResId,
          note: typeof p.note === 'string' ? p.note.slice(0, 500) : '',
          feeAmount: typeof p.feeAmount === 'string' ? p.feeAmount.slice(0, 120) : null,
          createdAtMs:
            typeof p.createdAtMs === 'number' && Number.isFinite(p.createdAtMs)
              ? p.createdAtMs
              : Date.now(),
        });
      }

      const cleanPosts: BackupPartnerPostRecord[] = [];
      const postIdSet = new Set<number>();
      for (const item of rawPosts) {
        if (!item || typeof item !== 'object') continue;
        const p = item as Partial<BackupPartnerPostRecord>;
        const id = Number(p.id);
        const apartmentNo = typeof p.apartmentNo === 'string' ? p.apartmentNo.trim() : '';
        if (
          !Number.isInteger(id) ||
          id <= 0 ||
          postIdSet.has(id) ||
          !aptSet.has(apartmentNo) ||
          typeof p.nickname !== 'string' ||
          !isValidDateStr(typeof p.dateStr === 'string' ? p.dateStr : '') ||
          (p.sessionFormat !== 'match' && p.sessionFormat !== 'training' && p.sessionFormat !== 'rally') ||
          (p.status !== 'open' && p.status !== 'matched' && p.status !== 'closed')
        ) {
          continue;
        }
        postIdSet.add(id);
        cleanPosts.push({
          id,
          apartmentNo,
          nickname: p.nickname.trim().slice(0, 24) || 'Oyuncu',
          skillLevel: Math.min(7, Math.max(1, Number(p.skillLevel) || 3)),
          sessionFormat: p.sessionFormat,
          dateStr: p.dateStr!,
          startHour: Math.min(22, Math.max(7, Number(p.startHour) || 18)),
          endHour: Math.min(23, Math.max(8, Number(p.endHour) || 20)),
          note: typeof p.note === 'string' ? p.note.slice(0, 240) : null,
          status: p.status,
          createdAtMs:
            typeof p.createdAtMs === 'number' && Number.isFinite(p.createdAtMs)
              ? p.createdAtMs
              : Date.now(),
        });
      }

      const cleanReplies: BackupPartnerReplyRecord[] = [];
      const replyIdSet = new Set<number>();
      for (const item of rawReplies) {
        if (!item || typeof item !== 'object') continue;
        const r = item as Partial<BackupPartnerReplyRecord>;
        const id = Number(r.id);
        const postId = Number(r.postId);
        const apartmentNo = typeof r.apartmentNo === 'string' ? r.apartmentNo.trim() : '';
        if (
          !Number.isInteger(id) ||
          id <= 0 ||
          replyIdSet.has(id) ||
          !postIdSet.has(postId) ||
          !aptSet.has(apartmentNo) ||
          typeof r.nickname !== 'string' ||
          typeof r.message !== 'string'
        ) {
          continue;
        }
        replyIdSet.add(id);
        cleanReplies.push({
          id,
          postId,
          apartmentNo,
          nickname: r.nickname.trim().slice(0, 24) || 'Oyuncu',
          message: r.message.trim().slice(0, 300),
          createdAtMs:
            typeof r.createdAtMs === 'number' && Number.isFinite(r.createdAtMs)
              ? r.createdAtMs
              : Date.now(),
        });
      }

      const cleanClosures: CourtClosureItem[] = [];
      const closureKeySet = new Set<string>();
      const closureIdSet = new Set<number>();
      for (const item of rawClosures) {
        if (!item || typeof item !== 'object') continue;
        const c = item as Partial<CourtClosureItem>;
        const id = Number(c.id);
        const dateStr = typeof c.dateStr === 'string' ? c.dateStr.trim() : '';
        const hour = Number(c.hour);
        const reasonType: ClosureReasonType =
          c.reasonType === 'maintenance' || c.reasonType === 'event' || c.reasonType === 'other'
            ? c.reasonType
            : 'other';
        const reasonText = typeof c.reasonText === 'string' ? c.reasonText.trim().slice(0, 240) : '';
        const key = `${dateStr}:${hour}`;
        if (
          !Number.isInteger(id) ||
          id <= 0 ||
          closureIdSet.has(id) ||
          !isValidDateStr(dateStr) ||
          !Number.isInteger(hour) ||
          hour < 7 ||
          hour >= COURT_CLOSE_HOUR ||
          !reasonText ||
          closureKeySet.has(key)
        ) {
          continue;
        }
        closureIdSet.add(id);
        closureKeySet.add(key);
        cleanClosures.push({
          id,
          dateStr,
          hour,
          reasonType,
          reasonText,
          createdAtMs:
            typeof c.createdAtMs === 'number' && Number.isFinite(c.createdAtMs)
              ? c.createdAtMs
              : Date.now(),
        });
      }

      const cleanNoShows: NoShowReportItem[] = [];
      const noShowIdSet = new Set<number>();
      for (const item of rawNoShows) {
        if (!item || typeof item !== 'object') continue;
        const n = item as Partial<NoShowReportItem>;
        const id = Number(n.id);
        const reporterApt = typeof n.reporterApartmentNo === 'string' ? n.reporterApartmentNo.trim() : '';
        const reportedApt = typeof n.reportedApartmentNo === 'string' ? n.reportedApartmentNo.trim() : '';
        const dateStr = typeof n.dateStr === 'string' ? n.dateStr.trim() : '';
        const hour = Number(n.hour);
        const status: NoShowReportStatus =
          n.status === 'pending' || n.status === 'reviewed' || n.status === 'dismissed'
            ? n.status
            : 'pending';
        if (
          !Number.isInteger(id) ||
          id <= 0 ||
          noShowIdSet.has(id) ||
          !aptSet.has(reporterApt) ||
          !reportedApt ||
          !isValidDateStr(dateStr) ||
          !Number.isInteger(hour) ||
          hour < 7 ||
          hour >= COURT_CLOSE_HOUR
        ) {
          continue;
        }
        noShowIdSet.add(id);
        const linkedResId =
          n.reservationId !== null && n.reservationId !== undefined && resIdSet.has(Number(n.reservationId))
            ? Number(n.reservationId)
            : null;
        cleanNoShows.push({
          id,
          reservationId: linkedResId,
          reportedApartmentNo: reportedApt.slice(0, 24),
          reporterApartmentNo: reporterApt,
          dateStr,
          hour,
          note: typeof n.note === 'string' ? n.note.slice(0, 300) : null,
          status,
          adminNote: typeof n.adminNote === 'string' ? n.adminNote.slice(0, 300) : null,
          createdAtMs:
            typeof n.createdAtMs === 'number' && Number.isFinite(n.createdAtMs)
              ? n.createdAtMs
              : Date.now(),
          reviewedAtMs:
            typeof n.reviewedAtMs === 'number' && Number.isFinite(n.reviewedAtMs)
              ? n.reviewedAtMs
              : null,
        });
      }

      await withTransaction(async (tx) => {
        await tx.execute('DELETE FROM no_show_reports');
        await tx.execute('DELETE FROM court_closures');
        await tx.execute('DELETE FROM partner_replies');
        await tx.execute('DELETE FROM partner_posts');
        await tx.execute('DELETE FROM penalties');
        await tx.execute('DELETE FROM reservations');
        await tx.execute('DELETE FROM apartments');

        for (const a of cleanApts) {
          await tx.execute(
            `INSERT INTO apartments (apartment_no, resident_label, password_hash, password_encrypted, ban_until_ms, ban_reason, created_at_ms)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              a.apartmentNo,
              a.residentLabel,
              a.passwordHash,
              a.passwordEncrypted,
              a.banUntilMs,
              a.banReason,
              a.createdAtMs,
            ]
          );
        }

        for (const r of cleanRes) {
          await tx.execute(
            `INSERT INTO reservations (id, apartment_no, date_str, hour, start_ms, end_ms, play_type, status, created_at_ms, cancelled_at_ms, late_cancel)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              r.id,
              r.apartmentNo,
              r.dateStr,
              r.hour,
              r.startMs,
              r.endMs,
              r.playType,
              r.status,
              r.createdAtMs,
              r.cancelledAtMs,
              r.lateCancel ? 1 : 0,
            ]
          );
        }

        for (const p of cleanPen) {
          await tx.execute(
            `INSERT INTO penalties (id, apartment_no, type, action, reservation_id, note, fee_amount, created_at_ms)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              p.id,
              p.apartmentNo,
              p.type,
              p.action,
              p.reservationId,
              p.note,
              p.feeAmount,
              p.createdAtMs,
            ]
          );
        }

        for (const post of cleanPosts) {
          await tx.execute(
            `INSERT INTO partner_posts (id, apartment_no, nickname, skill_level, session_format, date_str, start_hour, end_hour, note, status, created_at_ms)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              post.id,
              post.apartmentNo,
              post.nickname,
              post.skillLevel,
              post.sessionFormat,
              post.dateStr,
              post.startHour,
              post.endHour,
              post.note,
              post.status,
              post.createdAtMs,
            ]
          );
        }

        for (const reply of cleanReplies) {
          await tx.execute(
            `INSERT INTO partner_replies (id, post_id, apartment_no, nickname, message, created_at_ms)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              reply.id,
              reply.postId,
              reply.apartmentNo,
              reply.nickname,
              reply.message,
              reply.createdAtMs,
            ]
          );
        }

        for (const c of cleanClosures) {
          await tx.execute(
            `INSERT INTO court_closures (id, date_str, hour, reason_type, reason_text, created_at_ms)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [c.id, c.dateStr, c.hour, c.reasonType, c.reasonText, c.createdAtMs]
          );
        }

        for (const n of cleanNoShows) {
          await tx.execute(
            `INSERT INTO no_show_reports (id, reservation_id, reported_apartment_no, reporter_apartment_no, date_str, hour, note, status, admin_note, created_at_ms, reviewed_at_ms)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              n.id,
              n.reservationId,
              n.reportedApartmentNo,
              n.reporterApartmentNo,
              n.dateStr,
              n.hour,
              n.note,
              n.status,
              n.adminNote,
              n.createdAtMs,
              n.reviewedAtMs,
            ]
          );
        }

        if (isPostgres) {
          for (const tbl of [
            'reservations',
            'penalties',
            'partner_posts',
            'partner_replies',
            'court_closures',
            'no_show_reports',
          ]) {
            await tx.execute(
              `SELECT setval(pg_get_serial_sequence('${tbl}', 'id'), COALESCE((SELECT MAX(id) FROM ${tbl}), 1), (SELECT COUNT(*) > 0 FROM ${tbl}))`
            );
          }
        }
      });

      broadcastEvent({ type: 'directory:changed' });
      broadcastEvent({ type: 'partner:changed' });
      broadcastEvent({ type: 'closure:changed' });
      broadcastEvent({ type: 'noshows:changed' });

      res.json({
        ok: true,
        counts: {
          apartments: cleanApts.length,
          reservations: cleanRes.length,
          penalties: cleanPen.length,
          partnerPosts: cleanPosts.length,
          partnerReplies: cleanReplies.length,
          courtClosures: cleanClosures.length,
          noShowReports: cleanNoShows.length,
        },
      });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        res.status(400).json({ error: 'Yedek dosyasında çakışan aktif saat dilimi bulunuyor.' });
        return;
      }
      console.error('Admin restore error:', err);
      res.status(500).json({ error: 'Yedek geri yüklenirken hata oluştu.' });
    }
  });

  // Add a new apartment unit
  app.post('/api/admin/apartments', requireAuth('admin'), async (req, res) => {
    try {
      const apartmentNo =
        typeof req.body?.apartmentNo === 'string' ? req.body.apartmentNo.trim() : '';
      const residentLabelRaw =
        typeof req.body?.residentLabel === 'string' ? req.body.residentLabel.trim() : '';
      const passwordRaw =
        typeof req.body?.password === 'string' ? req.body.password.trim() : '';

      if (
        !apartmentNo ||
        apartmentNo.length > 24 ||
        !/^[A-Za-z0-9ğüşıöçĞÜŞİÖÇ./\-\s]+$/.test(apartmentNo)
      ) {
        res.status(400).json({
          error: 'Geçerli bir daire/blok numarası girin (en fazla 24 karakter, örn: B1-12 veya K2/4).',
        });
        return;
      }

      const existing = await db.queryOne<{ apartment_no: string }>(
        'SELECT apartment_no FROM apartments WHERE apartment_no = ?',
        [apartmentNo]
      );
      if (existing) {
        res.status(409).json({ error: `${apartmentNo} zaten kayıtlı.` });
        return;
      }

      if (passwordRaw && passwordRaw.length < 4) {
        res.status(400).json({ error: 'Şifre en az 4 karakter olmalıdır.' });
        return;
      }

      const generated = passwordRaw || generateReadablePasscode(8);
      const hash = hashPasscode(generated);
      const encrypted = encryptPasscodeForAdmin(generated);
      const residentLabel = residentLabelRaw || `Daire ${apartmentNo}`;

      await db.execute(
        'INSERT INTO apartments (apartment_no, resident_label, password_hash, password_encrypted, ban_until_ms, ban_reason, created_at_ms) VALUES (?, ?, ?, ?, NULL, NULL, ?)',
        [apartmentNo, residentLabel, hash, encrypted, Date.now()]
      );

      broadcastEvent({ type: 'directory:changed' });

      res.status(201).json({
        apartmentNo,
        residentLabel,
        issuedPasscode: generated,
      });
    } catch (err) {
      console.error('Add apartment error:', err);
      res.status(500).json({ error: 'Daire eklenirken hata oluştu.' });
    }
  });

  // Bulk-delete unassigned apartments (those without a password) so admin keeps only invited residents
  app.delete('/api/admin/apartments/unassigned/cleanup', requireAuth('admin'), async (_req, res) => {
    try {
      const info = await db.execute('DELETE FROM apartments WHERE password_hash IS NULL');
      broadcastEvent({ type: 'directory:changed' });
      res.json({ deletedCount: info.changes });
    } catch (err) {
      console.error('Cleanup unassigned apartments error:', err);
      res.status(500).json({ error: 'Şifresiz daireler temizlenirken hata oluştu.' });
    }
  });

  // Delete an apartment unit (Admin only)
  app.delete('/api/admin/apartments/:apartmentNo', requireAuth('admin'), async (req, res) => {
    try {
      const apartmentNo = req.params.apartmentNo.trim();
      const info = await db.execute('DELETE FROM apartments WHERE apartment_no = ?', [apartmentNo]);
      if (info.changes === 0) {
        res.status(404).json({ error: 'Daire bulunamadı.' });
        return;
      }
      broadcastEvent({ type: 'directory:changed' });
      broadcastEvent({ type: 'apartment:changed', apartmentNo });
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete apartment error:', err);
      res.status(500).json({ error: 'Daire silinirken hata oluştu.' });
    }
  });

  // Assign or reset a single apartment's passcode
  app.post('/api/admin/apartments/:apartmentNo/password', requireAuth('admin'), async (req, res) => {
    try {
      const apartmentNo = req.params.apartmentNo.trim();
      const customPassword =
        typeof req.body?.password === 'string' ? req.body.password.trim() : '';

      const apt = await db.queryOne<{ apartment_no: string }>(
        'SELECT apartment_no FROM apartments WHERE apartment_no = ?',
        [apartmentNo]
      );
      if (!apt) {
        res.status(404).json({ error: 'Daire bulunamadı.' });
        return;
      }

      if (customPassword && (customPassword.length < 4 || customPassword.length > 64)) {
        res.status(400).json({ error: 'Daire şifresi 4 ile 64 karakter arasında olmalıdır.' });
        return;
      }

      const issuedPasscode = customPassword || generateReadablePasscode(8);
      const hash = hashPasscode(issuedPasscode);
      const encrypted = encryptPasscodeForAdmin(issuedPasscode);

      await db.execute(
        'UPDATE apartments SET password_hash = ?, password_encrypted = ? WHERE apartment_no = ?',
        [hash, encrypted, apartmentNo]
      );

      broadcastEvent({ type: 'directory:changed' });

      res.json({
        apartmentNo,
        issuedPasscode,
      });
    } catch (err) {
      console.error('Set password error:', err);
      res.status(500).json({ error: 'Şifre güncellenirken hata oluştu.' });
    }
  });

  // Batch-assign passcodes to all apartments without a passcode yet
  app.post('/api/admin/apartments/batch-passwords', requireAuth('admin'), async (_req, res) => {
    try {
      const missingRows = await db.queryAll<{ apartment_no: string }>(
        'SELECT apartment_no FROM apartments WHERE password_hash IS NULL'
      );

      if (missingRows.length === 0) {
        res.json({ issued: [] });
        return;
      }

      const issued: { apartmentNo: string; passcode: string }[] = [];

      await withTransaction(async (tx) => {
        for (const row of missingRows) {
          const passcode = generateReadablePasscode(8);
          const hash = hashPasscode(passcode);
          const encrypted = encryptPasscodeForAdmin(passcode);
          await tx.execute(
            'UPDATE apartments SET password_hash = ?, password_encrypted = ? WHERE apartment_no = ?',
            [hash, encrypted, row.apartment_no]
          );
          issued.push({ apartmentNo: row.apartment_no, passcode });
        }
      });

      broadcastEvent({ type: 'directory:changed' });

      res.json({ issued });
    } catch (err) {
      console.error('Batch password error:', err);
      res.status(500).json({ error: 'Toplu şifre üretilirken hata oluştu.' });
    }
  });

  // Record a non-resident court usage violation (1st = warning, 2nd+ = 1 month ban + optional fee)
  app.post('/api/admin/violations', requireAuth('admin'), async (req, res) => {
    try {
      const apartmentNo =
        typeof req.body?.apartmentNo === 'string' ? req.body.apartmentNo.trim() : '';
      const noteRaw = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
      const feeRaw = typeof req.body?.feeAmount === 'string' ? req.body.feeAmount.trim() : '';
      const reservationId =
        req.body?.reservationId !== undefined && req.body?.reservationId !== null
          ? Number(req.body.reservationId)
          : null;

      if (!apartmentNo) {
        res.status(400).json({ error: 'Daire numarası seçilmelidir.' });
        return;
      }

      const apt = await db.queryOne<{ apartment_no: string; ban_until_ms: number | string | null }>(
        'SELECT apartment_no, ban_until_ms FROM apartments WHERE apartment_no = ?',
        [apartmentNo]
      );

      if (!apt) {
        res.status(404).json({ error: 'Daire bulunamadı.' });
        return;
      }

      const clock = getClockNow();

      const outcome = await withTransaction(async (tx) => {
        const priorRow = await tx.queryOne<{ cnt: number | string }>(
          "SELECT COUNT(*) as cnt FROM penalties WHERE apartment_no = ? AND type = 'non_resident_violation'",
          [apartmentNo]
        );

        const isRepeat = Number(priorRow?.cnt ?? 0) >= 1;
        const action = isRepeat ? 'ban_30d' : 'warning';
        const defaultNote = isRepeat
          ? 'Daire sakini olmadan tekrarlanan kort kullanımı tespit edildi. 1 aylık rezervasyon hakkı iptal edildi.'
          : 'Kortu kullanan kişiler arasında daire sakini bulunmadığı tespit edildi. İlk tespit uyarısı verildi.';
        const note = noteRaw
          ? `${noteRaw} (${isRepeat ? 'Tekrar ihlal — 1 ay kısıtlama' : 'İlk tespit — Uyarı'})`
          : defaultNote;
        const feeAmount = isRepeat && feeRaw ? feeRaw : null;

        await tx.execute(
          `INSERT INTO penalties (apartment_no, type, action, reservation_id, note, fee_amount, created_at_ms)
           VALUES (?, 'non_resident_violation', ?, ?, ?, ?, ?)`,
          [
            apartmentNo,
            action,
            reservationId && Number.isInteger(reservationId) ? reservationId : null,
            note,
            feeAmount,
            clock.nowMs,
          ]
        );

        let banUntilMs: number | null = null;
        if (isRepeat) {
          banUntilMs = clock.nowMs + VIOLATION_BAN_DAYS * 24 * 60 * 60 * 1000;
          const prevBan = apt.ban_until_ms !== null ? Number(apt.ban_until_ms) : 0;
          const effectiveBanUntil = Math.max(prevBan, banUntilMs);
          const banReason = feeAmount
            ? `Daire sakini ihlali (1 ay kısıtlama · Ücretli ceza: ${feeAmount})`
            : 'Daire sakini olmadan tekrarlanan kort kullanımı (1 ay kısıtlama)';
          await tx.execute(
            'UPDATE apartments SET ban_until_ms = ?, ban_reason = ? WHERE apartment_no = ?',
            [effectiveBanUntil, banReason, apartmentNo]
          );
          banUntilMs = effectiveBanUntil;
        }

        return { action, banUntilMs, note, feeAmount };
      });

      broadcastEvent({ type: 'apartment:changed', apartmentNo });

      res.status(201).json(outcome);
    } catch (err) {
      console.error('Log violation error:', err);
      res.status(500).json({ error: 'İhlal kaydedilirken hata oluştu.' });
    }
  });

  // Record a verified No-Show (1st within 30d = warning, 2nd+ = 10-day ban)
  app.post('/api/admin/no-shows', requireAuth('admin'), async (req, res) => {
    try {
      const apartmentNo =
        typeof req.body?.apartmentNo === 'string' ? req.body.apartmentNo.trim() : '';
      const noteRaw = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
      const reportId =
        req.body?.reportId !== undefined && req.body?.reportId !== null
          ? Number(req.body.reportId)
          : null;
      const reservationId =
        req.body?.reservationId !== undefined && req.body?.reservationId !== null
          ? Number(req.body.reservationId)
          : null;

      if (!apartmentNo) {
        res.status(400).json({ error: 'Daire numarası seçilmelidir.' });
        return;
      }

      const apt = await db.queryOne<{ apartment_no: string; ban_until_ms: number | string | null }>(
        'SELECT apartment_no, ban_until_ms FROM apartments WHERE apartment_no = ?',
        [apartmentNo]
      );
      if (!apt) {
        res.status(404).json({ error: 'Daire bulunamadı.' });
        return;
      }

      const clock = getClockNow();
      const monthStartMs = getIstanbulMonthStartMs(clock.nowMs);

      const outcome = await withTransaction(async (tx) => {
        const priorRow = await tx.queryOne<{ cnt: number | string }>(
          "SELECT COUNT(*) as cnt FROM penalties WHERE apartment_no = ? AND type = 'no_show' AND created_at_ms >= ?",
          [apartmentNo, monthStartMs]
        );

        const isRepeat = Number(priorRow?.cnt ?? 0) >= NO_SHOW_WARNING_LIMIT;
        const action: 'warning' | 'ban_10d' = isRepeat ? 'ban_10d' : 'warning';
        const defaultNote = isRepeat
          ? 'Aynı takvim ayı içinde tekrarlanan No-Show (rezervasyona gelmeme) tespiti. 10 günlük rezervasyon hakkı iptal edildi.'
          : 'Rezervasyona gelmeme (No-Show) tespiti. Bu ay içindeki ilk uyarı verildi; aynı ay içinde tekrarı halinde 10 gün rezervasyon hakkı iptal edilir.';
        const note = noteRaw
          ? `${noteRaw} (${isRepeat ? 'No-Show Tekrarı — 10 gün kısıtlama' : 'No-Show — Bu Ay İlk Uyarı'})`
          : defaultNote;

        await tx.execute(
          `INSERT INTO penalties (apartment_no, type, action, reservation_id, note, fee_amount, created_at_ms)
           VALUES (?, 'no_show', ?, ?, ?, NULL, ?)`,
          [
            apartmentNo,
            action,
            reservationId && Number.isInteger(reservationId) ? reservationId : null,
            note,
            clock.nowMs,
          ]
        );

        let banUntilMs: number | null = null;
        if (isRepeat) {
          banUntilMs = clock.nowMs + NO_SHOW_BAN_DAYS * 24 * 60 * 60 * 1000;
          const prevBan = apt.ban_until_ms !== null ? Number(apt.ban_until_ms) : 0;
          const effectiveBanUntil = Math.max(prevBan, banUntilMs);
          await tx.execute(
            'UPDATE apartments SET ban_until_ms = ?, ban_reason = ? WHERE apartment_no = ?',
            [
              effectiveBanUntil,
              'Aynı ay içinde tekrarlanan No-Show cezası (10 gün)',
              apartmentNo,
            ]
          );
          banUntilMs = effectiveBanUntil;
        }

        if (reportId && Number.isInteger(reportId) && reportId > 0) {
          const outcomeNote = isRepeat
            ? 'No-Show doğrulandı · 10 gün kısıtlama uygulandı'
            : 'No-Show doğrulandı · İlk uyarı işlendi';
          await tx.execute(
            "UPDATE no_show_reports SET status = 'reviewed', admin_note = COALESCE(NULLIF(admin_note, ''), ?), reviewed_at_ms = ? WHERE id = ?",
            [outcomeNote, clock.nowMs, reportId]
          );
        }

        return { action, banUntilMs, note };
      });

      broadcastEvent({ type: 'apartment:changed', apartmentNo });
      if (reportId && Number.isInteger(reportId) && reportId > 0) {
        broadcastEvent({ type: 'noshows:changed' });
      }

      res.status(201).json(outcome);
    } catch (err) {
      console.error('Log no-show error:', err);
      res.status(500).json({ error: 'No-Show kaydı işlenirken hata oluştu.' });
    }
  });

  // Management override to lift an active apartment ban
  app.post('/api/admin/apartments/:apartmentNo/lift-ban', requireAuth('admin'), async (req, res) => {
    try {
      const apartmentNo = req.params.apartmentNo.trim();
      const info = await db.execute(
        'UPDATE apartments SET ban_until_ms = NULL, ban_reason = NULL WHERE apartment_no = ?',
        [apartmentNo]
      );
      if (info.changes === 0) {
        res.status(404).json({ error: 'Daire bulunamadı.' });
        return;
      }
      broadcastEvent({ type: 'apartment:changed', apartmentNo });
      res.json({ ok: true });
    } catch (err) {
      console.error('Lift ban error:', err);
      res.status(500).json({ error: 'Kısıtlama kaldırılırken hata oluştu.' });
    }
  });

  // Management cancellation of a reservation (without automated resident late penalty)
  app.post('/api/admin/reservations/:id/cancel', requireAuth('admin'), async (req, res) => {
    try {
      const resId = Number(req.params.id);
      if (!Number.isInteger(resId) || resId <= 0) {
        res.status(400).json({ error: 'Geçersiz rezervasyon numarası.' });
        return;
      }
      const clock = getClockNow();
      const targetRow = await db.queryOne<{ apartment_no: string; date_str: string; hour: number | string }>(
        "SELECT apartment_no, date_str, hour FROM reservations WHERE id = ? AND status = 'active'",
        [resId]
      );
      if (!targetRow) {
        res.status(404).json({ error: 'Aktif rezervasyon bulunamadı.' });
        return;
      }
      await db.execute(
        "UPDATE reservations SET status = 'cancelled_ontime', cancelled_at_ms = ?, late_cancel = 0 WHERE id = ? AND status = 'active'",
        [clock.nowMs, resId]
      );
      broadcastEvent({
        type: 'schedule:changed',
        action: 'cancelled',
        dateStr: targetRow.date_str,
        hour: Number(targetRow.hour),
        apartmentNo: targetRow.apartment_no,
        reservationId: resId,
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('Admin cancel error:', err);
      res.status(500).json({ error: 'Rezervasyon iptal edilirken hata oluştu.' });
    }
  });

  // Close court hours for event/maintenance with mandatory justification (Admin only)
  app.post('/api/admin/closures', requireAuth('admin'), async (req, res) => {
    try {
      const dateStr = typeof req.body?.dateStr === 'string' ? req.body.dateStr.trim() : '';
      const startHour = Number(req.body?.startHour);
      const endHour = Number(req.body?.endHour);
      const reasonTypeRaw = req.body?.reasonType;
      const reasonType: ClosureReasonType | null =
        reasonTypeRaw === 'maintenance' || reasonTypeRaw === 'event' || reasonTypeRaw === 'other'
          ? reasonTypeRaw
          : null;
      const reasonText =
        typeof req.body?.reasonText === 'string' ? req.body.reasonText.trim() : '';
      const cancelExisting = req.body?.cancelExisting === true;

      const clock = getClockNow();
      if (!isValidDateStr(dateStr)) {
        res.status(400).json({ error: 'Geçersiz tarih formatı.' });
        return;
      }
      if (dateStr < clock.dateStr) {
        res.status(400).json({ error: 'Geçmiş tarihler için kort kapatma kaydı oluşturulamaz.' });
        return;
      }
      const openHour = getCourtOpenHourForDate(dateStr);
      if (
        !Number.isInteger(startHour) ||
        !Number.isInteger(endHour) ||
        startHour < openHour ||
        endHour > COURT_CLOSE_HOUR ||
        startHour >= endHour
      ) {
        res.status(400).json({
          error: `Geçerli bir saat aralığı seçin (${getCourtHoursLabelForDate(dateStr)}).`,
        });
        return;
      }
      if (!reasonType) {
        res.status(400).json({ error: 'Geçerli bir kapatma nedeni türü seçin.' });
        return;
      }
      if (reasonText.length < 3 || reasonText.length > 240) {
        res.status(400).json({
          error: 'Kort kapatma gerekçesi en az 3, en fazla 240 karakter olmalıdır.',
        });
        return;
      }

      const hours: number[] = [];
      for (let h = startHour; h < endHour; h++) {
        hours.push(h);
      }

      const outcome = await withTransaction(async (tx) => {
        const placeholders = hours.map(() => '?').join(',');
        const conflicts = await tx.queryAll<RawReservationRow>(
          `SELECT * FROM reservations WHERE date_str = ? AND status = 'active' AND hour IN (${placeholders}) ORDER BY hour ASC`,
          [dateStr, ...hours]
        );

        if (conflicts.length > 0 && !cancelExisting) {
          const summary = conflicts
            .map((c) => `${pad2(Number(c.hour))}:00 (Daire ${c.apartment_no})`)
            .join(', ');
          throw {
            status: 409,
            message: `Seçilen saat aralığında aktif rezervasyonlar bulunuyor: ${summary}. Kapatmak için "Çakışan aktif rezervasyonları cezasız iptal et" seçeneğini işaretleyin.`,
          };
        }

        const cancelledList: { id: number; hour: number; apartmentNo: string }[] = [];
        if (conflicts.length > 0 && cancelExisting) {
          for (const c of conflicts) {
            const cId = Number(c.id);
            await tx.execute(
              "UPDATE reservations SET status = 'cancelled_ontime', cancelled_at_ms = ?, late_cancel = 0 WHERE id = ? AND status = 'active'",
              [clock.nowMs, cId]
            );
            cancelledList.push({
              id: cId,
              hour: Number(c.hour),
              apartmentNo: c.apartment_no,
            });
          }
        }

        for (const h of hours) {
          if (isPostgres) {
            await tx.execute(
              `INSERT INTO court_closures (date_str, hour, reason_type, reason_text, created_at_ms)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT (date_str, hour) DO UPDATE
               SET reason_type = EXCLUDED.reason_type,
                   reason_text = EXCLUDED.reason_text,
                   created_at_ms = EXCLUDED.created_at_ms`,
              [dateStr, h, reasonType, reasonText, clock.nowMs]
            );
          } else {
            await tx.execute(
              `INSERT INTO court_closures (date_str, hour, reason_type, reason_text, created_at_ms)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(date_str, hour) DO UPDATE
               SET reason_type = excluded.reason_type,
                   reason_text = excluded.reason_text,
                   created_at_ms = excluded.created_at_ms`,
              [dateStr, h, reasonType, reasonText, clock.nowMs]
            );
          }
        }

        return {
          closedHours: hours,
          cancelledCount: cancelledList.length,
          cancelledList,
        };
      });

      for (const c of outcome.cancelledList) {
        broadcastEvent({
          type: 'schedule:changed',
          action: 'cancelled',
          dateStr,
          hour: c.hour,
          apartmentNo: c.apartmentNo,
          reservationId: c.id,
        });
      }
      broadcastEvent({ type: 'closure:changed', dateStr });

      res.status(201).json({
        closedHours: outcome.closedHours,
        cancelledCount: outcome.cancelledCount,
      });
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'status' in err && 'message' in err) {
        const typed = err as { status: number; message: string };
        res.status(typed.status).json({ error: typed.message });
        return;
      }
      console.error('Create court closure error:', err);
      res.status(500).json({ error: 'Kort kapatma kaydı oluşturulurken hata oluştu.' });
    }
  });

  // Reopen all closed hours on a given date (Admin only)
  app.delete('/api/admin/closures/by-date/:dateStr', requireAuth('admin'), async (req, res) => {
    try {
      const dateStr = typeof req.params.dateStr === 'string' ? req.params.dateStr.trim() : '';
      if (!isValidDateStr(dateStr)) {
        res.status(400).json({ error: 'Geçersiz tarih formatı.' });
        return;
      }
      const info = await db.execute('DELETE FROM court_closures WHERE date_str = ?', [dateStr]);
      broadcastEvent({ type: 'closure:changed', dateStr });
      res.json({ deletedCount: info.changes });
    } catch (err) {
      console.error('Delete court closures by date error:', err);
      res.status(500).json({ error: 'Kort kapatma kayıtları kaldırılırken hata oluştu.' });
    }
  });

  // Reopen a single closed hour by closure ID (Admin only)
  app.delete('/api/admin/closures/:id', requireAuth('admin'), async (req, res) => {
    try {
      const closureId = Number(req.params.id);
      if (!Number.isInteger(closureId) || closureId <= 0) {
        res.status(400).json({ error: 'Geçersiz kapatma kaydı numarası.' });
        return;
      }
      const existing = await db.queryOne<{ date_str: string }>(
        'SELECT date_str FROM court_closures WHERE id = ?',
        [closureId]
      );
      if (!existing) {
        res.status(404).json({ error: 'Kapatma kaydı bulunamadı.' });
        return;
      }
      await db.execute('DELETE FROM court_closures WHERE id = ?', [closureId]);
      broadcastEvent({ type: 'closure:changed', dateStr: existing.date_str });
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete court closure error:', err);
      res.status(500).json({ error: 'Kort kapatma kaydı kaldırılırken hata oluştu.' });
    }
  });

  // --- NO-SHOW REPORT ROUTES (Kullanılmayan Rezervasyon Bildirimi) ---

  // Resident reports an active reserved slot today where the court is unused
  app.post('/api/no-show-reports', requireAuth('resident'), async (req: AuthenticatedRequest, res) => {
    try {
      const reporterAptNo = req.session!.apartmentNo!;
      const dateStr = typeof req.body?.dateStr === 'string' ? req.body.dateStr.trim() : '';
      const hour = Number(req.body?.hour);
      const noteRaw = typeof req.body?.note === 'string' ? req.body.note.trim() : '';

      const clock = getClockNow();
      if (!isValidDateStr(dateStr) || dateStr !== clock.dateStr) {
        res.status(400).json({
          error: 'Yalnızca bugünkü kullanılmayan rezervasyonlar için bildirim gönderilebilir.',
        });
        return;
      }
      const openHour = getCourtOpenHourForDate(dateStr);
      if (!Number.isInteger(hour) || hour < openHour || hour >= COURT_CLOSE_HOUR) {
        res.status(400).json({
          error: `Geçersiz saat seçimi (${getCourtHoursLabelForDate(dateStr)}).`,
        });
        return;
      }
      if (noteRaw.length > 300) {
        res.status(400).json({ error: 'Açıklama notu en fazla 300 karakter olabilir.' });
        return;
      }

      const { startMs } = getSlotBoundsMs(dateStr, hour);
      if (startMs > clock.nowMs) {
        res.status(400).json({
          error: 'Henüz başlangıç saati gelmemiş bir rezervasyon için bildirim oluşturulamaz.',
        });
        return;
      }

      const activeRes = await db.queryOne<RawReservationRow>(
        "SELECT * FROM reservations WHERE date_str = ? AND hour = ? AND status = 'active'",
        [dateStr, hour]
      );
      if (!activeRes) {
        res.status(404).json({ error: 'Bu saat dilimi için aktif bir rezervasyon bulunamadı.' });
        return;
      }
      if (activeRes.apartment_no === reporterAptNo) {
        res.status(400).json({ error: 'Kendi dairenizin rezervasyonunu bildiremezsiniz.' });
        return;
      }

      const existingPending = await db.queryOne<{ id: number | string }>(
        "SELECT id FROM no_show_reports WHERE reporter_apartment_no = ? AND date_str = ? AND hour = ? AND status = 'pending'",
        [reporterAptNo, dateStr, hour]
      );
      if (existingPending) {
        res.status(409).json({
          error: 'Bu saat dilimi için yöneticiye iletilmiş bekleyen bir bildiriminiz zaten bulunuyor.',
        });
        return;
      }

      const insertedId = await db.insertReturningId(
        `INSERT INTO no_show_reports
         (reservation_id, reported_apartment_no, reporter_apartment_no, date_str, hour, note, status, admin_note, created_at_ms, reviewed_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL, ?, NULL)`,
        [
          Number(activeRes.id),
          activeRes.apartment_no,
          reporterAptNo,
          dateStr,
          hour,
          noteRaw || null,
          clock.nowMs,
        ]
      );

      const createdRow = await db.queryOne<RawNoShowReportRow>(
        'SELECT * FROM no_show_reports WHERE id = ?',
        [insertedId]
      );
      if (!createdRow) {
        res.status(500).json({ error: 'Bildirim kaydedildi ancak okunamadı.' });
        return;
      }

      const report = mapNoShowReportRow(createdRow);
      broadcastEvent({ type: 'noshows:changed' });

      const emailSent = await sendAdminNoShowEmail(report);

      res.status(201).json({ report, emailSent });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        res.status(409).json({
          error: 'Bu saat dilimi için yöneticiye iletilmiş bekleyen bir bildiriminiz zaten bulunuyor.',
        });
        return;
      }
      console.error('Create no-show report error:', err);
      res.status(500).json({ error: 'Bildirim gönderilirken bir hata oluştu.' });
    }
  });

  // Admin updates no-show report status (reviewed / dismissed)
  app.patch('/api/admin/no-show-reports/:id', requireAuth('admin'), async (req, res) => {
    try {
      const reportId = Number(req.params.id);
      if (!Number.isInteger(reportId) || reportId <= 0) {
        res.status(400).json({ error: 'Geçersiz bildirim numarası.' });
        return;
      }
      const nextStatus = req.body?.status;
      if (nextStatus !== 'reviewed' && nextStatus !== 'dismissed') {
        res.status(400).json({ error: 'Geçersiz bildirim durumu.' });
        return;
      }
      const adminNoteRaw =
        typeof req.body?.adminNote === 'string' ? req.body.adminNote.trim().slice(0, 300) : '';

      const existing = await db.queryOne<{ id: number | string }>(
        'SELECT id FROM no_show_reports WHERE id = ?',
        [reportId]
      );
      if (!existing) {
        res.status(404).json({ error: 'Bildirim kaydı bulunamadı.' });
        return;
      }

      const clock = getClockNow();
      await db.execute(
        'UPDATE no_show_reports SET status = ?, admin_note = ?, reviewed_at_ms = ? WHERE id = ?',
        [nextStatus, adminNoteRaw || null, clock.nowMs, reportId]
      );

      broadcastEvent({ type: 'noshows:changed' });
      res.json({ ok: true, status: nextStatus });
    } catch (err) {
      console.error('Update no-show report error:', err);
      res.status(500).json({ error: 'Bildirim durumu güncellenemedi.' });
    }
  });

  // Admin deletes a no-show report
  app.delete('/api/admin/no-show-reports/:id', requireAuth('admin'), async (req, res) => {
    try {
      const reportId = Number(req.params.id);
      if (!Number.isInteger(reportId) || reportId <= 0) {
        res.status(400).json({ error: 'Geçersiz bildirim numarası.' });
        return;
      }
      const info = await db.execute('DELETE FROM no_show_reports WHERE id = ?', [reportId]);
      if (info.changes === 0) {
        res.status(404).json({ error: 'Bildirim kaydı bulunamadı.' });
        return;
      }
      broadcastEvent({ type: 'noshows:changed' });
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete no-show report error:', err);
      res.status(500).json({ error: 'Bildirim kaydı silinemedi.' });
    }
  });

  // --- PARTNER FINDER ROUTES (Oyun Arkadaşı Arayanlar - apartment_no is NEVER exposed) ---

  app.get('/api/partners', async (req, res) => {
    try {
      const clock = getClockNow();
      const session = parseBearerSession(req);
      const viewerAptNo = session?.role === 'resident' ? session.apartmentNo ?? null : null;
      const minDate = shiftDateStr(clock.dateStr, -1);

      const postRows = await db.queryAll<RawPartnerPostRow>(
        'SELECT * FROM partner_posts WHERE date_str >= ? ORDER BY created_at_ms DESC LIMIT 120',
        [minDate]
      );

      const replyRows =
        postRows.length > 0
          ? await db.queryAll<RawPartnerReplyRow>(
              `SELECT * FROM partner_replies WHERE post_id IN (${postRows.map(() => '?').join(',')}) ORDER BY created_at_ms ASC`,
              postRows.map((p) => Number(p.id))
            )
          : [];

      const repliesByPost = new Map<number, PartnerReplyItem[]>();
      for (const r of replyRows) {
        const mapped = mapPartnerReplyRow(r, viewerAptNo);
        const list = repliesByPost.get(mapped.postId) ?? [];
        list.push(mapped);
        repliesByPost.set(mapped.postId, list);
      }

      const payload: PartnerBoardResponse = {
        posts: postRows.map((p) =>
          mapPartnerPostRow(p, viewerAptNo, repliesByPost.get(Number(p.id)) ?? [])
        ),
        todayStr: clock.dateStr,
        nowMs: clock.nowMs,
      };
      res.json(payload);
    } catch (err) {
      console.error('Partner board fetch error:', err);
      res.status(500).json({ error: 'Oyun arkadaşı ilanları yüklenemedi.' });
    }
  });

  app.post('/api/partners', requireAuth('resident'), async (req: AuthenticatedRequest, res) => {
    try {
      const apartmentNo = req.session!.apartmentNo!;
      const nickname = typeof req.body?.nickname === 'string' ? req.body.nickname.trim() : '';
      const skillLevel = Number(req.body?.skillLevel);
      const formatRaw = req.body?.sessionFormat;
      const sessionFormat: PartnerFormat | null =
        formatRaw === 'match' || formatRaw === 'training' || formatRaw === 'rally'
          ? formatRaw
          : null;
      const dateStr = typeof req.body?.dateStr === 'string' ? req.body.dateStr.trim() : '';
      const startHour = Number(req.body?.startHour);
      const endHour = Number(req.body?.endHour);
      const noteRaw = typeof req.body?.note === 'string' ? req.body.note.trim() : '';

      if (nickname.length < 2 || nickname.length > 24) {
        res.status(400).json({ error: 'Takma ad (nickname) 2 ile 24 karakter arasında olmalıdır.' });
        return;
      }
      if (!Number.isInteger(skillLevel) || skillLevel < 1 || skillLevel > 7) {
        res.status(400).json({ error: 'Oyun seviyesi 1 ile 7 arasında seçilmelidir.' });
        return;
      }
      if (!sessionFormat) {
        res.status(400).json({ error: 'Oyun türü (Maç, Antrenman veya Ralli) seçilmelidir.' });
        return;
      }
      const clock = getClockNow();
      if (!isValidDateStr(dateStr) || dateStr < clock.dateStr) {
        res.status(400).json({ error: 'Geçerli ve bugünden eski olmayan bir tarih seçin.' });
        return;
      }
      const openHour = getCourtOpenHourForDate(dateStr);
      if (
        !Number.isInteger(startHour) ||
        !Number.isInteger(endHour) ||
        startHour < openHour ||
        endHour > COURT_CLOSE_HOUR ||
        endHour <= startHour
      ) {
        res.status(400).json({
          error: `Geçerli bir saat aralığı seçin (${getCourtHoursLabelForDate(dateStr)}).`,
        });
        return;
      }
      if (noteRaw.length > 240) {
        res.status(400).json({ error: 'Açıklama notu en fazla 240 karakter olabilir.' });
        return;
      }

      const createdAtMs = Date.now();
      const insertedId = await db.insertReturningId(
        `INSERT INTO partner_posts
         (apartment_no, nickname, skill_level, session_format, date_str, start_hour, end_hour, note, status, created_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
        [
          apartmentNo,
          nickname,
          skillLevel,
          sessionFormat,
          dateStr,
          startHour,
          endHour,
          noteRaw || null,
          createdAtMs,
        ]
      );

      const row = await db.queryOne<RawPartnerPostRow>(
        'SELECT * FROM partner_posts WHERE id = ?',
        [insertedId]
      );
      if (!row) {
        res.status(500).json({ error: 'İlan oluşturuldu ancak okunamadı.' });
        return;
      }

      broadcastEvent({ type: 'partner:changed' });
      res.status(201).json({ post: mapPartnerPostRow(row, apartmentNo, []) });
    } catch (err) {
      console.error('Create partner post error:', err);
      res.status(500).json({ error: 'Oyun arkadaşı ilanı oluşturulurken hata oluştu.' });
    }
  });

  app.post('/api/partners/:id/replies', requireAuth('resident'), async (req: AuthenticatedRequest, res) => {
    try {
      const apartmentNo = req.session!.apartmentNo!;
      const postId = Number(req.params.id);
      if (!Number.isInteger(postId) || postId <= 0) {
        res.status(400).json({ error: 'Geçersiz ilan numarası.' });
        return;
      }

      const nickname = typeof req.body?.nickname === 'string' ? req.body.nickname.trim() : '';
      const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';

      if (nickname.length < 2 || nickname.length > 24) {
        res.status(400).json({ error: 'Takma ad (nickname) 2 ile 24 karakter arasında olmalıdır.' });
        return;
      }
      if (message.length < 1 || message.length > 300) {
        res.status(400).json({ error: 'Cevap mesajı 1 ile 300 karakter arasında olmalıdır.' });
        return;
      }

      const post = await db.queryOne<{ id: number | string; status: PartnerPostStatus }>(
        'SELECT id, status FROM partner_posts WHERE id = ?',
        [postId]
      );
      if (!post) {
        res.status(404).json({ error: 'İlan bulunamadı.' });
        return;
      }
      if (post.status === 'closed') {
        res.status(400).json({ error: 'Bu ilan kapatılmış olduğu için cevap yazılamaz.' });
        return;
      }

      const createdAtMs = Date.now();
      const replyId = await db.insertReturningId(
        'INSERT INTO partner_replies (post_id, apartment_no, nickname, message, created_at_ms) VALUES (?, ?, ?, ?, ?)',
        [postId, apartmentNo, nickname, message, createdAtMs]
      );
      const replyRow = await db.queryOne<RawPartnerReplyRow>(
        'SELECT * FROM partner_replies WHERE id = ?',
        [replyId]
      );

      broadcastEvent({ type: 'partner:changed' });
      res.status(201).json({
        reply: replyRow ? mapPartnerReplyRow(replyRow, apartmentNo) : null,
      });
    } catch (err) {
      console.error('Create partner reply error:', err);
      res.status(500).json({ error: 'Cevap gönderilirken hata oluştu.' });
    }
  });

  app.patch('/api/partners/:id/status', requireAuth('resident'), async (req: AuthenticatedRequest, res) => {
    try {
      const apartmentNo = req.session!.apartmentNo!;
      const postId = Number(req.params.id);
      const nextStatus = req.body?.status;
      if (!Number.isInteger(postId) || postId <= 0) {
        res.status(400).json({ error: 'Geçersiz ilan numarası.' });
        return;
      }
      if (nextStatus !== 'open' && nextStatus !== 'matched' && nextStatus !== 'closed') {
        res.status(400).json({ error: 'Geçersiz ilan durumu.' });
        return;
      }

      const post = await db.queryOne<{ apartment_no: string }>(
        'SELECT apartment_no FROM partner_posts WHERE id = ?',
        [postId]
      );
      if (!post) {
        res.status(404).json({ error: 'İlan bulunamadı.' });
        return;
      }
      if (post.apartment_no !== apartmentNo) {
        res.status(403).json({ error: 'Yalnızca kendi ilanınızın durumunu güncelleyebilirsiniz.' });
        return;
      }

      await db.execute('UPDATE partner_posts SET status = ? WHERE id = ?', [nextStatus, postId]);
      broadcastEvent({ type: 'partner:changed' });
      res.json({ ok: true, status: nextStatus });
    } catch (err) {
      console.error('Update partner post status error:', err);
      res.status(500).json({ error: 'İlan durumu güncellenemedi.' });
    }
  });

  app.delete('/api/partners/:id', requireAuth(), async (req: AuthenticatedRequest, res) => {
    try {
      const postId = Number(req.params.id);
      if (!Number.isInteger(postId) || postId <= 0) {
        res.status(400).json({ error: 'Geçersiz ilan numarası.' });
        return;
      }
      const post = await db.queryOne<{ apartment_no: string }>(
        'SELECT apartment_no FROM partner_posts WHERE id = ?',
        [postId]
      );
      if (!post) {
        res.status(404).json({ error: 'İlan bulunamadı.' });
        return;
      }
      const isAdmin = req.session!.role === 'admin';
      const isOwner =
        req.session!.role === 'resident' && req.session!.apartmentNo === post.apartment_no;
      if (!isAdmin && !isOwner) {
        res.status(403).json({ error: 'Bu ilanı silme yetkiniz bulunmamaktadır.' });
        return;
      }

      await db.execute('DELETE FROM partner_posts WHERE id = ?', [postId]);
      broadcastEvent({ type: 'partner:changed' });
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete partner post error:', err);
      res.status(500).json({ error: 'İlan silinirken hata oluştu.' });
    }
  });

  // İzmir · Karşıyaka weather forecast (30-min memory + DB cache, Open-Meteo + MET Norway fallback, 429 cooldown)
  const KARSIYAKA_MET_NO_URL =
    'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=38.4556&lon=27.1103';
  const WEATHER_CACHE_TTL_MS = 30 * 60 * 1000;
  const OPEN_METEO_COOLDOWN_MS = 30 * 60 * 1000;
  const FAILURE_COOLDOWN_MS = 5 * 60 * 1000;

  let weatherCache: { expiresAtMs: number; data: WeatherResponse } | null = null;
  let openMeteoCooldownUntilMs = 0;
  let weatherFailureCooldownUntilMs = 0;
  let weatherInFlight: Promise<WeatherResponse> | null = null;

  function metSymbolToWmo(symbolCode: string | undefined): number {
    const s = (symbolCode || '').toLowerCase();
    if (!s) return 2;
    if (s.includes('thunder')) return 95;
    if (s.includes('snow') || s.includes('sleet')) return 71;
    if (s.includes('rainshowers')) return 80;
    if (s.includes('rain')) return 61;
    if (s.includes('drizzle')) return 51;
    if (s.includes('fog')) return 45;
    if (s.startsWith('clearsky')) return 0;
    if (s.startsWith('fair')) return 1;
    if (s.startsWith('partlycloudy')) return 2;
    if (s.startsWith('cloudy')) return 3;
    return 2;
  }

  function estimateMetPrecipProb(symbolCode: string | undefined, precipMm: number): number {
    const s = (symbolCode || '').toLowerCase();
    if (precipMm >= 1.5 || s.includes('heavyrain')) return 85;
    if (precipMm >= 0.3 || s.includes('rain') || s.includes('sleet') || s.includes('thunder')) return 65;
    if (precipMm > 0 || s.includes('drizzle')) return 40;
    if (s.includes('cloudy')) return 10;
    return 0;
  }

  function parseMetNoPayload(rawInput: unknown, nowMs: number): WeatherResponse {
    const raw = (rawInput ?? {}) as {
      properties?: {
        timeseries?: {
          time?: string;
          data?: {
            instant?: { details?: { air_temperature?: number; wind_speed?: number } };
            next_1_hours?: {
              summary?: { symbol_code?: string };
              details?: { precipitation_amount?: number };
            };
            next_6_hours?: {
              summary?: { symbol_code?: string };
              details?: { precipitation_amount?: number };
            };
          };
        }[];
      };
    };

    const series = raw.properties?.timeseries ?? [];
    const hourly: WeatherHourlySlot[] = [];
    const seenHour = new Set<string>();
    const dailyAgg = new Map<
      string,
      {
        minC: number;
        maxC: number;
        windMaxKmh: number;
        precipProbMax: number;
        repCode: number;
        repPriority: number;
      }
    >();

    let current: WeatherResponse['current'] = null;

    for (const item of series) {
      if (!item.time) continue;
      const ms = Date.parse(item.time);
      if (Number.isNaN(ms)) continue;
      const ist = getIstanbulClock(ms);
      const instant = item.data?.instant?.details;
      const tempC = Math.round(Number(instant?.air_temperature ?? 0));
      const windKmh = Math.round(Number(instant?.wind_speed ?? 0) * 3.6);
      const next1 = item.data?.next_1_hours;
      const next6 = item.data?.next_6_hours;
      const symbolCode = next1?.summary?.symbol_code || next6?.summary?.symbol_code;
      const precipMm = Number(
        next1?.details?.precipitation_amount ?? next6?.details?.precipitation_amount ?? 0
      );
      const weatherCode = metSymbolToWmo(symbolCode);
      const precipProb = estimateMetPrecipProb(symbolCode, precipMm);

      if (!current) {
        current = {
          tempC,
          weatherCode,
          conditionLabel: describeWmoCode(weatherCode),
          windKmh,
        };
      }

      const key = `${ist.dateStr}-${ist.hour}`;
      if (!seenHour.has(key)) {
        seenHour.add(key);
        hourly.push({
          dateStr: ist.dateStr,
          hour: ist.hour,
          tempC,
          weatherCode,
          conditionLabel: describeWmoCode(weatherCode),
          precipProb,
          windKmh,
        });
      }

      const existing = dailyAgg.get(ist.dateStr);
      const priority = ist.hour >= 11 && ist.hour <= 16 ? 2 : ist.hour >= 8 && ist.hour <= 22 ? 1 : 0;
      if (!existing) {
        dailyAgg.set(ist.dateStr, {
          minC: tempC,
          maxC: tempC,
          windMaxKmh: windKmh,
          precipProbMax: precipProb,
          repCode: weatherCode,
          repPriority: priority,
        });
      } else {
        existing.minC = Math.min(existing.minC, tempC);
        existing.maxC = Math.max(existing.maxC, tempC);
        existing.windMaxKmh = Math.max(existing.windMaxKmh, windKmh);
        existing.precipProbMax = Math.max(existing.precipProbMax, precipProb);
        if (priority >= existing.repPriority) {
          existing.repCode = weatherCode;
          existing.repPriority = priority;
        }
      }
    }

    const daily: WeatherDailyItem[] = Array.from(dailyAgg.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([dateStr, agg]) => ({
        dateStr,
        weatherCode: agg.repCode,
        conditionLabel: describeWmoCode(agg.repCode),
        tempMinC: agg.minC,
        tempMaxC: agg.maxC,
        precipProbMax: agg.precipProbMax,
        windMaxKmh: agg.windMaxKmh,
      }));

    return {
      available: hourly.length > 0 && daily.length > 0,
      locationLabel: 'İzmir · Karşıyaka',
      fetchedAtMs: nowMs,
      current,
      daily,
      hourly,
    };
  }

  async function saveWeatherToDb(payload: WeatherResponse) {
    try {
      const serialized = JSON.stringify(payload);
      if (isPostgres) {
        await db.execute(
          "INSERT INTO settings (key, value) VALUES ('weather_cache_v1', ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
          [serialized]
        );
      } else {
        await db.execute(
          "INSERT OR REPLACE INTO settings (key, value) VALUES ('weather_cache_v1', ?)",
          [serialized]
        );
      }
    } catch {
      // Non-critical cache persistence
    }
  }

  async function loadWeatherFromDb(): Promise<WeatherResponse | null> {
    try {
      const row = await db.queryOne<{ value: string }>(
        "SELECT value FROM settings WHERE key = 'weather_cache_v1'"
      );
      if (!row?.value) return null;
      const parsed = JSON.parse(row.value) as WeatherResponse;
      return parsed && parsed.available ? parsed : null;
    } catch {
      return null;
    }
  }

  async function fetchFreshWeather(now: number): Promise<WeatherResponse> {
    // 1. Try Open-Meteo when not on 429 cooldown
    if (now >= openMeteoCooldownUntilMs) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(KARSIYAKA_OPEN_METEO_URL, {
          signal: controller.signal,
          headers: { 'User-Agent': 'SoyakSiestaTenis/1.0' },
        });
        if (res.status === 429) {
          openMeteoCooldownUntilMs = now + OPEN_METEO_COOLDOWN_MS;
          console.warn('Open-Meteo rate-limited (429); switching to MET Norway fallback.');
        } else if (res.ok) {
          const parsed = parseOpenMeteoPayload(await res.json(), now);
          if (parsed.available) {
            weatherCache = { expiresAtMs: now + WEATHER_CACHE_TTL_MS, data: parsed };
            void saveWeatherToDb(parsed);
            return parsed;
          }
        }
      } catch (err) {
        openMeteoCooldownUntilMs = now + 10 * 60 * 1000;
        console.warn('Open-Meteo fetch failed, trying MET Norway fallback:', (err as Error)?.message);
      } finally {
        clearTimeout(timeout);
      }
    }

    // 2. Fallback provider: MET Norway Locationforecast (free, global ECMWF, separate rate limit)
    const metController = new AbortController();
    const metTimeout = setTimeout(() => metController.abort(), 5500);
    try {
      const metRes = await fetch(KARSIYAKA_MET_NO_URL, {
        signal: metController.signal,
        headers: {
          'User-Agent': 'SoyakSiestaTenis/1.0 (https://soyaksiestatenis.onrender.com)',
          Accept: 'application/json',
        },
      });
      if (metRes.ok) {
        const parsed = parseMetNoPayload(await metRes.json(), now);
        if (parsed.available) {
          weatherCache = { expiresAtMs: now + WEATHER_CACHE_TTL_MS, data: parsed };
          void saveWeatherToDb(parsed);
          return parsed;
        }
      } else {
        console.warn(`MET Norway weather fallback HTTP ${metRes.status}`);
      }
    } catch (err) {
      console.warn('MET Norway weather fallback failed:', (err as Error)?.message);
    } finally {
      clearTimeout(metTimeout);
    }

    // 3. Fallback to persisted DB / stale cache if still reasonably fresh (< 3 hours), else unavailable (client will try direct browser fetch)
    weatherFailureCooldownUntilMs = now + FAILURE_COOLDOWN_MS;
    const stale = weatherCache?.data ?? (await loadWeatherFromDb());
    if (stale && now - stale.fetchedAtMs < 3 * 60 * 60 * 1000) {
      weatherCache = { expiresAtMs: now + FAILURE_COOLDOWN_MS, data: stale };
      return stale;
    }

    return {
      available: false,
      locationLabel: 'İzmir · Karşıyaka',
      fetchedAtMs: now,
      current: null,
      daily: [],
      hourly: [],
    };
  }

  app.get('/api/weather', async (_req, res) => {
    const now = Date.now();
    if (weatherCache && weatherCache.expiresAtMs > now) {
      res.json(weatherCache.data);
      return;
    }

    if (!weatherCache) {
      const dbCached = await loadWeatherFromDb();
      if (dbCached && now - dbCached.fetchedAtMs < WEATHER_CACHE_TTL_MS) {
        weatherCache = {
          expiresAtMs: dbCached.fetchedAtMs + WEATHER_CACHE_TTL_MS,
          data: dbCached,
        };
        res.json(dbCached);
        return;
      }
    }

    if (now < weatherFailureCooldownUntilMs) {
      res.json(
        weatherCache?.data ?? {
          available: false,
          locationLabel: 'İzmir · Karşıyaka',
          fetchedAtMs: now,
          current: null,
          daily: [],
          hourly: [],
        }
      );
      return;
    }

    if (!weatherInFlight) {
      weatherInFlight = fetchFreshWeather(now).finally(() => {
        weatherInFlight = null;
      });
    }
    const result = await weatherInFlight;
    res.json(result);
  });

  // Mount Vite middleware in development, or serve built dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Tennis court reservation server listening on http://0.0.0.0:${port}`);

    // Run nightly 00:00 TSİ JSON backup email check on startup & every 5 minutes
    void runDailyBackupEmailIfDue();
    const dailyBackupTimer = setInterval(() => {
      void runDailyBackupEmailIfDue();
    }, 5 * 60 * 1000);
    dailyBackupTimer.unref?.();

    if (isProd && process.env.DISABLE_KEEP_ALIVE !== 'true') {
      const externalBase = (process.env.KEEP_ALIVE_URL || process.env.RENDER_EXTERNAL_URL || '')
        .trim()
        .replace(/\/$/, '');
      if (externalBase.startsWith('https://') || externalBase.startsWith('http://')) {
        const keepAliveTimer = setInterval(() => {
          fetch(`${externalBase}/api/ping`, {
            method: 'GET',
            headers: { 'User-Agent': 'SoyakSiestaKeepAlive/1.0' },
            signal: AbortSignal.timeout(8000),
          }).catch(() => {});
        }, 13 * 60 * 1000);
        keepAliveTimer.unref?.();
      }
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
