import { Sparkles } from 'lucide-react';

/**
 * Custom crisp SVG trio: Candy Cane (Çubuk Şeker), Santa-Hat Snowman (Kardan Adam),
 * Decorated Pine Tree & Star (Noel Ağacı), and Gift Box (Hediye Paketi).
 */
export function NewYearSymbolsCluster({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={`inline-flex items-center ${compact ? 'gap-1' : 'gap-1.5'} shrink-0`}
      aria-hidden="true"
    >
      {/* Çubuk Şeker (Candy Cane) */}
      <svg viewBox="0 0 24 24" className={compact ? 'w-4 h-4' : 'w-5 h-5'} fill="none">
        <path
          d="M14.5 21V9.5C14.5 6.74 12.26 4.5 9.5 4.5C6.74 4.5 4.5 6.74 4.5 9.5V10.5"
          stroke="#ffffff"
          strokeWidth="4.4"
          strokeLinecap="round"
        />
        <path
          d="M14.5 21V9.5C14.5 6.74 12.26 4.5 9.5 4.5C6.74 4.5 4.5 6.74 4.5 9.5V10.5"
          stroke="#dc2626"
          strokeWidth="4.4"
          strokeLinecap="round"
          strokeDasharray="2.5 3.1"
        />
        <path
          d="M14.5 21V9.5C14.5 6.74 12.26 4.5 9.5 4.5C6.74 4.5 4.5 6.74 4.5 9.5V10.5"
          stroke="#7f1d1d"
          strokeWidth="0.6"
          strokeLinecap="round"
          opacity="0.35"
        />
      </svg>

      {/* Noel Şapkalı Kardan Adam (Santa-Hat Snowman) */}
      <svg viewBox="0 0 24 24" className={compact ? 'w-4 h-4' : 'w-5 h-5'} fill="none">
        <circle cx="12" cy="17.3" r="4.7" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1" />
        <circle cx="12" cy="10.2" r="3.4" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1" />
        {/* Santa Hat */}
        <path d="M8.5 8.2C9.2 4.5 13 3.2 15.8 5.2L17 7.2L8.5 8.2Z" fill="#dc2626" />
        <rect x="8.1" y="7.1" width="7.8" height="1.8" rx="0.9" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.5" />
        <circle cx="17.2" cy="6.6" r="1.2" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.5" />
        {/* Scarf */}
        <path d="M9.3 13C10.8 13.7 13.2 13.7 14.7 13" stroke="#16a34a" strokeWidth="1.9" strokeLinecap="round" />
        <path d="M13.5 13.2L14.8 15.6" stroke="#16a34a" strokeWidth="1.4" strokeLinecap="round" />
        {/* Face */}
        <circle cx="10.8" cy="10" r="0.55" fill="#0f172a" />
        <circle cx="13.2" cy="10" r="0.55" fill="#0f172a" />
        <path d="M12 10.7L14.4 11.2L12 11.7Z" fill="#f97316" />
        {/* Buttons */}
        <circle cx="12" cy="16.3" r="0.6" fill="#dc2626" />
        <circle cx="12" cy="18.4" r="0.6" fill="#dc2626" />
      </svg>

      {/* Süslü Çam Ağacı & Yıldız */}
      <svg viewBox="0 0 24 24" className={compact ? 'w-4 h-4' : 'w-5 h-5'} fill="none">
        <rect x="10.7" y="18.2" width="2.6" height="3.2" rx="0.5" fill="#92400e" />
        <path d="M12 4.5L17.5 11.5H6.5L12 4.5Z" fill="#16a34a" />
        <path d="M12 8.5L19 15.5H5L12 8.5Z" fill="#15803d" />
        <path d="M12 12L20 18.8H4L12 12Z" fill="#166534" />
        <path
          d="M12 1.8L12.7 3.3L14.3 3.5L13.1 4.6L13.4 6.2L12 5.4L10.6 6.2L10.9 4.6L9.7 3.5L11.3 3.3L12 1.8Z"
          fill="#facc15"
        />
        <circle cx="10.5" cy="13.2" r="0.95" fill="#ef4444" />
        <circle cx="14.2" cy="15.8" r="0.95" fill="#fbbf24" />
        <circle cx="9.2" cy="16.8" r="0.95" fill="#38bdf8" />
      </svg>

      {/* Hediye Paketi (Gift Box) */}
      <svg viewBox="0 0 24 24" className={compact ? 'w-4 h-4' : 'w-5 h-5'} fill="none">
        <rect x="4" y="9" width="16" height="11.5" rx="2" fill="#dc2626" />
        <rect x="3" y="6.5" width="18" height="3.5" rx="1.2" fill="#ef4444" />
        <rect x="10.8" y="6.5" width="2.4" height="14" fill="#fbbf24" />
        <path d="M12 6.5C10 4 7 4.2 7.5 6.5H12Z" fill="#facc15" />
        <path d="M12 6.5C14 4 17 4.2 16.5 6.5H12Z" fill="#facc15" />
      </svg>
    </span>
  );
}

/**
 * Tiny holly & berry accent for festive cards when New Year mode is enabled.
 */
export function FestiveHollyAccent({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none">
      <path
        d="M12 13C9 10 5 10.5 3.5 13C6 14 7.5 16.5 9 17.5C10.5 16 11.2 14.5 12 13Z"
        fill="#15803d"
      />
      <path
        d="M12 13C15 10 19 10.5 20.5 13C18 14 16.5 16.5 15 17.5C13.5 16 12.8 14.5 12 13Z"
        fill="#166534"
      />
      <circle cx="12" cy="11.2" r="2" fill="#dc2626" />
      <circle cx="10.2" cy="13.5" r="1.8" fill="#ef4444" />
      <circle cx="13.8" cy="13.5" r="1.8" fill="#b91c1c" />
    </svg>
  );
}

interface NewYearThemeToggleButtonProps {
  enabled: boolean;
  onToggle: () => void;
}

export function NewYearThemeToggleButton({
  enabled,
  onToggle,
}: NewYearThemeToggleButtonProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex items-center gap-2 text-xs">
        {enabled ? (
          <span className="inline-flex items-center gap-2 font-semibold text-amber-200">
            <Sparkles className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
            <span>Hoş Geldiniz · Ana Sayfa Yeni Yıl &amp; Kış Teması Aktif</span>
          </span>
        ) : (
          <span className="text-xs text-slate-500">
            Standart görünüm · İsterseniz yeni yıl temasına geçebilirsiniz
          </span>
        )}
      </div>

      <button
        type="button"
        aria-pressed={enabled}
        onClick={onToggle}
        className={`ml-auto min-h-[44px] px-4 py-2 rounded-2xl border-2 inline-flex items-center gap-3 text-xs font-bold transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
          enabled
            ? 'bg-gradient-to-r from-red-700 via-rose-700 to-red-800 border-amber-300 text-white shadow-[0_3px_0_0_#7f1d1d] hover:brightness-110'
            : 'bg-white border-red-300 text-slate-900 shadow-[0_3px_0_0_#fecaca] hover:border-red-500 hover:bg-rose-50/70'
        }`}
      >
        <NewYearSymbolsCluster />
        <span>{enabled ? 'Yeni Yıl Teması Açık' : 'Yeni Yıl Teması'}</span>
        <span
          className={`text-[11px] font-bold pl-2 border-l ${
            enabled
              ? 'border-white/30 text-amber-200'
              : 'border-red-200 text-red-700'
          }`}
        >
          {enabled ? 'Normal Görünüme Geç' : 'Aç'}
        </span>
      </button>
    </div>
  );
}

export function NewYearFestiveBanner() {
  return (
    <section
      aria-label="Yeni Yıl Kutlaması"
      className="relative overflow-hidden rounded-2xl border-2 border-amber-300/80 bg-gradient-to-br from-[#7f1d1d] via-[#991b1b] to-[#14532d] text-white shadow-xl"
    >
      {/* Subtle Festive Gold Starlight Backdrop Pattern */}
      <svg
        aria-hidden="true"
        className="absolute inset-0 w-full h-full pointer-events-none opacity-25"
        viewBox="0 0 800 220"
        preserveAspectRatio="xMidYMid slice"
      >
        <circle cx="95" cy="48" r="2.2" fill="#fde68a" />
        <circle cx="215" cy="175" r="2.5" fill="#fde68a" />
        <circle cx="345" cy="65" r="1.8" fill="#ffffff" />
        <circle cx="485" cy="160" r="2.8" fill="#fde68a" />
        <circle cx="615" cy="52" r="2.2" fill="#ffffff" />
        <circle cx="710" cy="140" r="2.4" fill="#fde68a" />
        <path d="M160 90L162 96L168 98L162 100L160 106L158 100L152 98L158 96Z" fill="#fde68a" />
        <path d="M565 82L568 90L576 92L568 94L565 102L562 94L554 92L562 90Z" fill="#fde68a" />
        <path d="M745 55L747 61L753 63L747 65L745 71L743 65L737 63L743 61Z" fill="#ffffff" />
      </svg>

      {/* Candy-Cane Holiday Ribbon */}
      <div
        aria-hidden="true"
        className="h-2 w-full relative z-10"
        style={{
          background:
            'repeating-linear-gradient(135deg, #dc2626 0px, #dc2626 11px, #ffffff 11px, #ffffff 19px, #16a34a 19px, #16a34a 30px, #ffffff 30px, #ffffff 38px)',
        }}
      />

      {/* Lush Pine Garland + Twinkling Christmas Lights + Hanging Ornaments */}
      <svg
        aria-hidden="true"
        viewBox="0 0 900 56"
        preserveAspectRatio="none"
        className="w-full h-11 sm:h-12 block pointer-events-none select-none relative z-10"
      >
        {/* Pine garland scallops */}
        <path
          d="M0,4 Q75,30 150,4 T300,4 T450,4 T600,4 T750,4 T900,4"
          fill="none"
          stroke="#15803d"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <path
          d="M0,4 Q75,30 150,4 T300,4 T450,4 T600,4 T750,4 T900,4"
          fill="none"
          stroke="#fbbf24"
          strokeWidth="1.4"
          strokeDasharray="4 7"
          opacity="0.85"
        />

        {/* Twinkling Fairy Bulbs */}
        {[
          { x: 38, y: 16, c: '#facc15', d: '0s' },
          { x: 112, y: 16, c: '#ef4444', d: '0.4s' },
          { x: 186, y: 15, c: '#38bdf8', d: '0.8s' },
          { x: 264, y: 15, c: '#4ade80', d: '1.1s' },
          { x: 338, y: 16, c: '#facc15', d: '0.2s' },
          { x: 414, y: 16, c: '#ef4444', d: '0.9s' },
          { x: 486, y: 16, c: '#38bdf8', d: '1.3s' },
          { x: 562, y: 16, c: '#facc15', d: '0.5s' },
          { x: 636, y: 15, c: '#ef4444', d: '1.0s' },
          { x: 714, y: 15, c: '#4ade80', d: '0.3s' },
          { x: 788, y: 16, c: '#facc15', d: '0.7s' },
          { x: 862, y: 16, c: '#ef4444', d: '1.2s' },
        ].map((b, i) => (
          <g key={i} className="ny-bulb" style={{ animationDelay: b.d }}>
            <circle cx={b.x} cy={b.y + 3} r="7" fill={b.c} opacity="0.28" />
            <rect x={b.x - 2} y={b.y - 3} width="4" height="3.5" rx="0.8" fill="#fbbf24" />
            <ellipse cx={b.x} cy={b.y + 3} rx="3.4" ry="4.5" fill={b.c} />
          </g>
        ))}

        {/* Hanging Christmas Baubles (Süs Topları) */}
        {[
          { x: 75, y: 18, c: '#dc2626', stripe: '#fde68a', d: '0s' },
          { x: 225, y: 14, c: '#f59e0b', stripe: '#ffffff', d: '0.6s' },
          { x: 375, y: 18, c: '#16a34a', stripe: '#fde68a', d: '1.2s' },
          { x: 525, y: 18, c: '#dc2626', stripe: '#ffffff', d: '0.3s' },
          { x: 675, y: 14, c: '#f59e0b', stripe: '#dc2626', d: '0.9s' },
          { x: 825, y: 18, c: '#16a34a', stripe: '#fde68a', d: '1.5s' },
        ].map((o, idx) => (
          <g key={idx} className="ny-ornament" style={{ animationDelay: o.d }}>
            <line x1={o.x} y1={o.y - 4} x2={o.x} y2={o.y + 8} stroke="#fde68a" strokeWidth="1.2" />
            <rect x={o.x - 2.5} y={o.y + 7} width="5" height="3" rx="0.8" fill="#facc15" />
            <circle cx={o.x} cy={o.y + 18} r="8.5" fill={o.c} stroke="#fde68a" strokeWidth="1" />
            <path
              d={`M${o.x - 6.5} ${o.y + 18} Q${o.x} ${o.y + 22} ${o.x + 6.5} ${o.y + 18}`}
              fill="none"
              stroke={o.stripe}
              strokeWidth="1.6"
              opacity="0.9"
            />
            <circle cx={o.x - 3} cy={o.y + 14.5} r="1.6" fill="#ffffff" opacity="0.45" />
          </g>
        ))}
      </svg>

      {/* Main Festive Content */}
      <div className="relative z-10 px-4 sm:px-7 pb-6 pt-2 flex flex-col md:flex-row items-center justify-between gap-5">
        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 sm:gap-5 text-center sm:text-left min-w-0">
          {/* Charming Santa-Hat Snowman + Candy Cane + Tennis Scene */}
          <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-gradient-to-b from-sky-900/80 via-emerald-950/70 to-slate-900/90 border-2 border-amber-300/75 flex items-center justify-center shrink-0 shadow-inner">
            <svg viewBox="0 0 96 96" className="w-22 h-22 sm:w-24 sm:h-24" aria-hidden="true">
              {/* Snow drift ground */}
              <ellipse cx="48" cy="84" rx="38" ry="8" fill="#f8fafc" />
              {/* Little golden stars in night sky */}
              <circle cx="16" cy="18" r="1.5" fill="#fde68a" />
              <circle cx="78" cy="20" r="1.8" fill="#fde68a" />
              <circle cx="28" cy="11" r="1.1" fill="#ffffff" />

              {/* Candy Cane on Left */}
              <path
                d="M19 80V40C19 34 13.5 31 9.5 34.5"
                stroke="#ffffff"
                strokeWidth="6.2"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M19 80V40C19 34 13.5 31 9.5 34.5"
                stroke="#dc2626"
                strokeWidth="6.2"
                strokeLinecap="round"
                strokeDasharray="4.5 4.5"
                fill="none"
              />

              {/* Snowman Body & Head */}
              <circle cx="48" cy="65" r="16.5" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.5" />
              <circle cx="48" cy="40" r="11.8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.5" />

              {/* Santa Hat */}
              <path d="M36 33C38 18 53 13 63 22L66 30L36 33Z" fill="#dc2626" />
              <rect x="34.5" y="29" width="27" height="5.2" rx="2.6" fill="#ffffff" stroke="#e2e8f0" strokeWidth="0.8" />
              <circle cx="67.5" cy="27.5" r="3.6" fill="#ffffff" stroke="#e2e8f0" strokeWidth="0.8" />

              {/* Holiday Green Scarf */}
              <path d="M38 50C43.5 53 52.5 53 58 50" stroke="#16a34a" strokeWidth="5" strokeLinecap="round" fill="none" />
              <path d="M53.5 51L59 62" stroke="#16a34a" strokeWidth="4.2" strokeLinecap="round" fill="none" />
              <path d="M56 56L59.5 62" stroke="#facc15" strokeWidth="1.5" strokeLinecap="round" />

              {/* Smile, Eyes, Carrot Nose */}
              <circle cx="43.8" cy="38.5" r="1.5" fill="#0f172a" />
              <circle cx="52.2" cy="38.5" r="1.5" fill="#0f172a" />
              <path d="M48 40.8L56.5 42.6L48 44.4Z" fill="#f97316" />
              <path d="M43.5 45.5Q48 48.2 52.5 45.5" stroke="#0f172a" strokeWidth="1.3" strokeLinecap="round" fill="none" />

              {/* Coal / Berry Buttons */}
              <circle cx="48" cy="61" r="1.8" fill="#dc2626" />
              <circle cx="48" cy="68" r="1.8" fill="#16a34a" />

              {/* Tennis Racket & Glowing Tennis Ball */}
              <line x1="62" y1="64" x2="74" y2="52" stroke="#15803d" strokeWidth="3.2" strokeLinecap="round" />
              <ellipse
                cx="78.5"
                cy="46.5"
                rx="7.5"
                ry="9.5"
                transform="rotate(42 78.5 46.5)"
                fill="#ecfdf5"
                stroke="#facc15"
                strokeWidth="2.4"
              />
              <circle cx="77" cy="76" r="4.8" fill="#bef264" stroke="#65a30d" strokeWidth="1.2" />
            </svg>
          </div>

          <div className="space-y-1.5 min-w-0">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-amber-200">
              <FestiveHollyAccent className="w-5 h-5 shrink-0" />
              <span>Soyak Siesta · Mutlu Noeller &amp; Yeni Yıl Coşkusu</span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white text-balance">
              Mutlu Yıllar! Yeni Yılda da Kortta Buluşalım
            </h2>
            <p className="text-xs sm:text-sm text-rose-50/95 leading-relaxed max-w-2xl">
              Işıltılı akşamlar, neşeli komşuluklar ve keyifli maçlarla dolu sıcacık bir yılbaşı ve yeni yıl dileriz. Kortumuz kış boyunca tüm komşularımıza açık!
            </p>
          </div>
        </div>

        {/* Right Decorated Christmas Tree & Gift Boxes */}
        <div className="hidden lg:flex items-center gap-2 shrink-0" aria-hidden="true">
          <svg viewBox="0 0 110 100" className="w-28 h-24">
            {/* Ground shadow */}
            <ellipse cx="55" cy="91" rx="44" ry="5" fill="#052e16" opacity="0.55" />
            {/* Christmas Tree */}
            <rect x="46" y="75" width="9" height="13" rx="1.5" fill="#78350f" />
            <path d="M50.5 14L71 39H30L50.5 14Z" fill="#16a34a" />
            <path d="M50.5 29L77 56H24L50.5 29Z" fill="#15803d" />
            <path d="M50.5 45L83 76H18L50.5 45Z" fill="#166534" />
            {/* Gold Tinsel Garland */}
            <path d="M36 37Q50 43 66 36" stroke="#fde68a" strokeWidth="2" fill="none" strokeLinecap="round" />
            <path d="M29 53Q50 61 73 53" stroke="#fde68a" strokeWidth="2" fill="none" strokeLinecap="round" />
            <path d="M23 70Q50 79 79 70" stroke="#fde68a" strokeWidth="2" fill="none" strokeLinecap="round" />
            {/* Shining Top Star */}
            <path
              d="M50.5 4L53.2 10.5L60.2 11.2L54.9 15.8L56.5 22.7L50.5 19.1L44.5 22.7L46.1 15.8L40.8 11.2L47.8 10.5L50.5 4Z"
              fill="#facc15"
            />
            {/* Baubles */}
            <circle cx="44" cy="46" r="2.8" fill="#ef4444" />
            <circle cx="58" cy="42" r="2.6" fill="#facc15" />
            <circle cx="38" cy="64" r="3" fill="#38bdf8" />
            <circle cx="56" cy="65" r="2.8" fill="#ef4444" />
            <circle cx="67" cy="68" r="2.6" fill="#facc15" />
            {/* Wrapped Gift Box 1 (Red & Gold) */}
            <rect x="14" y="75" width="20" height="15" rx="2" fill="#dc2626" stroke="#991b1b" strokeWidth="1" />
            <rect x="22.5" y="75" width="3" height="15" fill="#facc15" />
            <rect x="14" y="81" width="20" height="2.8" fill="#facc15" />
            <path d="M24 75C21.5 71.5 18 72 19 75H24Z" fill="#fde047" />
            <path d="M24 75C26.5 71.5 30 72 29 75H24Z" fill="#fde047" />
            {/* Wrapped Gift Box 2 (Gold & Crimson) */}
            <rect x="74" y="77" width="18" height="13" rx="2" fill="#f59e0b" stroke="#b45309" strokeWidth="1" />
            <rect x="81.5" y="77" width="3" height="13" fill="#dc2626" />
            <rect x="74" y="82.2" width="18" height="2.6" fill="#dc2626" />
          </svg>
        </div>
      </div>
    </section>
  );
}

const SNOWFLAKES = [
  { left: '4%', kind: 'dot', size: 5, duration: '18s', delay: '-3s', opacity: 0.42 },
  { left: '12%', kind: 'flake', size: 12, duration: '21s', delay: '-9s', opacity: 0.35 },
  { left: '21%', kind: 'dot', size: 6, duration: '17s', delay: '-5s', opacity: 0.4 },
  { left: '30%', kind: 'flake', size: 11, duration: '22s', delay: '-12s', opacity: 0.34 },
  { left: '40%', kind: 'dot', size: 5, duration: '19s', delay: '-7s', opacity: 0.42 },
  { left: '51%', kind: 'flake', size: 13, duration: '23s', delay: '-14s', opacity: 0.35 },
  { left: '62%', kind: 'dot', size: 6, duration: '18.5s', delay: '-4s', opacity: 0.4 },
  { left: '72%', kind: 'flake', size: 11, duration: '20.5s', delay: '-10s', opacity: 0.35 },
  { left: '82%', kind: 'dot', size: 5, duration: '17.5s', delay: '-6s', opacity: 0.42 },
  { left: '91%', kind: 'flake', size: 12, duration: '21.5s', delay: '-11s', opacity: 0.34 },
];

export function NewYearSnowfall() {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none overflow-hidden z-30"
    >
      {SNOWFLAKES.map((flake, idx) =>
        flake.kind === 'dot' ? (
          <span
            key={idx}
            className="ny-snowflake absolute top-0 rounded-full bg-amber-50/90"
            style={{
              left: flake.left,
              width: `${flake.size}px`,
              height: `${flake.size}px`,
              animationDuration: flake.duration,
              animationDelay: flake.delay,
              opacity: flake.opacity,
            }}
          />
        ) : (
          <svg
            key={idx}
            viewBox="0 0 24 24"
            className="ny-snowflake absolute top-0 text-amber-50/85"
            style={{
              left: flake.left,
              width: `${flake.size}px`,
              height: `${flake.size}px`,
              animationDuration: flake.duration,
              animationDelay: flake.delay,
              opacity: flake.opacity,
            }}
            fill="none"
          >
            <path
              d="M12 2V22M2 12H22M4.93 4.93L19.07 19.07M19.07 4.93L4.93 19.07"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
            <circle cx="12" cy="12" r="1.8" fill="currentColor" />
          </svg>
        )
      )}
    </div>
  );
}

function getOrganicGlowStyle(seed: number) {
  // Deterministic non-repeating pseudo-random duration (3.8s–8.6s) and negative phase offset
  const hashA = ((seed * 37 + 17) % 29) / 29;
  const hashB = ((seed * 53 + 11) % 31) / 31;
  const duration = (3.8 + hashA * 4.8).toFixed(2);
  const delay = -(hashB * 8.5).toFixed(2);
  return {
    animationDuration: `${duration}s`,
    animationDelay: `${delay}s`,
  };
}

function StarOutlineGlyph({
  cx,
  cy,
  r,
}: {
  cx: number;
  cy: number;
  r: number;
}) {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const rad = i % 2 === 0 ? r : r * 0.44;
    pts.push(`${(cx + Math.cos(angle) * rad).toFixed(1)},${(cy + Math.sin(angle) * rad).toFixed(1)}`);
  }
  const d = `M${pts.join('L')}Z`;
  return (
    <g>
      <circle cx={cx} cy={cy} r={r * 1.85} fill="#fbbf24" opacity="0.28" />
      <circle cx={cx} cy={cy} r={r * 1.15} fill="#fde047" opacity="0.32" />
      <path
        d={d}
        fill="none"
        stroke="#f59e0b"
        strokeWidth="5.2"
        strokeLinejoin="round"
        opacity="0.6"
      />
      <path
        d={d}
        fill="none"
        stroke="#fde047"
        strokeWidth="2.8"
        strokeLinejoin="round"
        opacity="0.9"
      />
      <path
        d={d}
        fill="none"
        stroke="#ffffff"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </g>
  );
}

export function NewYearLedGarlandFrame() {
  // Top star curtain ("Yıldız Işık Perdesi") — larger, brighter golden stars at organic heights
  const topCurtainDrops = [
    { x: 46, len: 42, starR: 12.2 },
    { x: 118, len: 26, starR: 8.8 },
    { x: 194, len: 50, starR: 13.8 },
    { x: 268, len: 31, starR: 9.5 },
    { x: 344, len: 44, starR: 12.5 },
    { x: 420, len: 24, starR: 8.2 },
    { x: 496, len: 49, starR: 13.5 },
    { x: 572, len: 29, starR: 9.2 },
    { x: 648, len: 43, starR: 12.4 },
    { x: 724, len: 25, starR: 8.6 },
    { x: 800, len: 50, starR: 13.6 },
    { x: 876, len: 30, starR: 9.6 },
    { x: 952, len: 44, starR: 12.5 },
    { x: 1028, len: 26, starR: 8.8 },
    { x: 1104, len: 48, starR: 13.4 },
    { x: 1166, len: 31, starR: 9.4 },
  ];

  // Larger, brighter warm-gold fairy-LED clusters along left & right edges
  const sideNodes = Array.from({ length: 20 }).map((_, i) => ({
    y: 26 + i * 38,
    branchOffset: i % 2 === 0 ? 11 : 5,
    idx: i,
  }));

  const bottomDots = Array.from({ length: 28 }).map((_, i) => ({
    x: 24 + i * 42,
    y: i % 2 === 0 ? 14 : 9,
    idx: i,
  }));

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-40 overflow-hidden select-none"
      style={{ filter: 'drop-shadow(0 0 6px rgba(253, 224, 71, 0.55))' }}
    >
      {/* Top Edge Warm-Gold Star Curtain ("Yıldız Işık Perdesi") */}
      <svg
        viewBox="0 0 1200 68"
        preserveAspectRatio="none"
        className="absolute top-0 left-0 right-0 w-full h-14 sm:h-16"
      >
        <path
          d="M0,2 Q300,11 600,3 T1200,2"
          fill="none"
          stroke="#fbbf24"
          strokeWidth="1.4"
          opacity="0.62"
        />

        {topCurtainDrops.map((drop, i) => {
          const midY = drop.len * 0.42;
          return (
            <g
              key={i}
              className="ny-glow-item"
              style={getOrganicGlowStyle(i + 3)}
            >
              <line
                x1={drop.x}
                y1={3}
                x2={drop.x}
                y2={drop.len - drop.starR * 0.8}
                stroke="#fde68a"
                strokeWidth="1.15"
                opacity="0.72"
              />
              {/* Bright fairy-light bead along vertical wire */}
              <circle cx={drop.x} cy={midY} r="7" fill="#f59e0b" opacity="0.38" />
              <circle cx={drop.x} cy={midY} r="3.4" fill="#fde047" opacity="0.92" />
              <circle cx={drop.x} cy={midY} r="2" fill="#ffffff" />
              {/* Glowing hollow star at tip */}
              <StarOutlineGlyph cx={drop.x} cy={drop.len} r={drop.starR} />
            </g>
          );
        })}
      </svg>

      {/* Bottom Edge Bright Warm Fairy-LED Strand (Desktop & Tablet) */}
      <svg
        viewBox="0 0 1200 26"
        preserveAspectRatio="none"
        className="hidden md:block absolute bottom-0 left-0 right-0 w-full h-6"
      >
        <path
          d="M0,22 Q42,10 84,22 T168,22 T252,22 T336,22 T420,22 T504,22 T588,22 T672,22 T756,22 T840,22 T924,22 T1008,22 T1092,22 T1200,22"
          fill="none"
          stroke="#fbbf24"
          strokeWidth="1.25"
          opacity="0.58"
        />
        {bottomDots.map((b) => (
          <g
            key={b.idx}
            className="ny-glow-item"
            style={getOrganicGlowStyle(b.idx + 41)}
          >
            <circle cx={b.x} cy={b.y} r="10.5" fill="#f59e0b" opacity="0.36" />
            <circle cx={b.x} cy={b.y} r="4.6" fill="#fde047" opacity="0.92" />
            <circle cx={b.x} cy={b.y} r="2.4" fill="#ffffff" />
          </g>
        ))}
      </svg>

      {/* Left Edge Warm Champagne Branch Fairy Lights */}
      <svg
        viewBox="0 0 34 800"
        preserveAspectRatio="none"
        className="absolute top-0 bottom-0 left-0 w-5 sm:w-7 h-full"
      >
        <path
          d="M5,0 Q14,35 6,70 T7,140 T6,210 T7,280 T6,350 T7,420 T6,490 T7,560 T6,630 T7,700 T6,800"
          fill="none"
          stroke="#fde68a"
          strokeWidth="1.2"
          opacity="0.56"
        />
        {sideNodes.map((n) => {
          const x = 7 + n.branchOffset;
          return (
            <g
              key={n.idx}
              className="ny-glow-item"
              style={getOrganicGlowStyle(n.idx + 89)}
            >
              <line
                x1={6}
                y1={n.y - 6}
                x2={x}
                y2={n.y}
                stroke="#fde68a"
                strokeWidth="1"
                opacity="0.6"
              />
              <circle cx={x} cy={n.y} r="11" fill="#f59e0b" opacity="0.38" />
              <circle cx={x} cy={n.y} r="4.8" fill="#fde047" opacity="0.95" />
              <circle cx={x} cy={n.y} r="2.5" fill="#ffffff" />
            </g>
          );
        })}
      </svg>

      {/* Right Edge Warm Champagne Branch Fairy Lights */}
      <svg
        viewBox="0 0 34 800"
        preserveAspectRatio="none"
        className="absolute top-0 bottom-0 right-0 w-5 sm:w-7 h-full"
      >
        <path
          d="M29,0 Q20,35 28,70 T27,140 T28,210 T27,280 T28,350 T27,420 T28,490 T27,560 T28,630 T27,700 T28,800"
          fill="none"
          stroke="#fde68a"
          strokeWidth="1.2"
          opacity="0.56"
        />
        {sideNodes.map((n) => {
          const x = 27 - n.branchOffset;
          return (
            <g
              key={n.idx}
              className="ny-glow-item"
              style={getOrganicGlowStyle(n.idx + 137)}
            >
              <line
                x1={28}
                y1={n.y - 6}
                x2={x}
                y2={n.y}
                stroke="#fde68a"
                strokeWidth="1"
                opacity="0.6"
              />
              <circle cx={x} cy={n.y} r="11" fill="#f59e0b" opacity="0.38" />
              <circle cx={x} cy={n.y} r="4.8" fill="#fde047" opacity="0.95" />
              <circle cx={x} cy={n.y} r="2.5" fill="#ffffff" />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

