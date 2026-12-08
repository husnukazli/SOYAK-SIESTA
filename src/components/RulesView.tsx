import { useState } from 'react';
import { AlertTriangle, BookOpen, ChevronDown, HelpCircle, ShieldCheck } from 'lucide-react';

interface RuleItem {
  number: string;
  title: string;
  content: React.ReactNode;
}

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

const GENERAL_RULES: RuleItem[] = [
  {
    number: '01',
    title: 'Kullanım Saatleri ve Giriş',
    content: (
      <>
        Tenis kortu <strong className="font-semibold tabular-nums text-slate-900">hafta içi 08:00 - 23:00</strong>,{' '}
        <strong className="font-semibold tabular-nums text-slate-900">hafta sonu 10:00 - 23:00</strong> saatleri arasında açıktır. Tüm rezervasyon ve iptal işlemleri, site yönetimi tarafından daireye tahsis edilen şifre ile bu uygulama üzerinden çevrim içi yapılır.
      </>
    ),
  },
  {
    number: '02',
    title: 'Günlük ve Aktif Sınır',
    content: (
      <>
        Mevcut rezervasyon saati tamamlanmadan yeni bir rezervasyon açılamaz ve aynı gün içinde birden fazla rezervasyon yapılamaz.
      </>
    ),
  },
  {
    number: '03',
    title: 'Yoğun Saat (18:00 - 21:00)',
    content: (
      <>
        Saat <strong className="font-semibold tabular-nums text-slate-900">18:00 - 21:00</strong> aralığında üst üste{' '}
        <strong className="font-semibold tabular-nums text-slate-900">2 gün</strong> rezervasyon yapılamaz. Bu saatler boş kalırsa aynı gün saat{' '}
        <strong className="font-semibold tabular-nums text-slate-900">15:00</strong> sonrasında yeniden rezerve edilebilir.
      </>
    ),
  },
  {
    number: '04',
    title: 'Bireysel Antrenman',
    content: (
      <>
        <span className="tabular-nums">18:00 - 21:00</span> yoğun saat aralığı dışında, antrenman amaçlı tek başına rezervasyon yapılabilir.
      </>
    ),
  },
  {
    number: '05',
    title: 'Rezervasyonsuz Kullanım',
    content: (
      <>
        Kort müsait olduğunda rezervasyon yapılmadan da kullanılabilir; ancak bu sırada başka bir daire tarafından rezerve edilirse kullanım hakkı rezervasyon sahibine geçer.
      </>
    ),
  },
  {
    number: '06',
    title: 'Cezasız İptal (3 Saat / 30 Dk Sınırı)',
    content: (
      <>
        Rezervasyon başlangıcından en geç{' '}
        <strong className="font-semibold tabular-nums text-slate-900">3 saat</strong> öncesine kadar cezasız iptal edilebilir (son 3 saat içinde açılan rezervasyonlarda{' '}
        <strong className="font-semibold tabular-nums text-slate-900">1 saat</strong> kalaya kadar cezasız iptal hakkı bulunur). Başlangıca{' '}
        <strong className="font-semibold tabular-nums text-slate-900">30 dakikadan az</strong> kala geç iptal hakkı biter ve işlem No-Show kapsamına girer.
      </>
    ),
  },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'single-active-daily',
    question: 'Neden aynı gün veya üst üste birden fazla rezervasyon yapamıyoruz?',
    answer:
      'Sitemizde tek bir kortumuz var ve hepimiz haftanın güzel saatlerini paylaşmak istiyoruz. Aktif veya günlük sınır olmasaydı, birkaç günün en iyi saatleri erkenden tek bir elde toplanabilirdi. Bu kural, “önce mevcut maçımızı oynayalım, ardından sıradaki planımızı yapalım” diyerek tüm komşularımıza eşit fırsat sunmak için var.',
  },
  {
    id: 'prime-hours',
    question: 'Akşam 18:00 - 21:00 saatleri neden daha kısıtlı ve bireysel antrenmana kapalı?',
    answer:
      'İş çıkışı ve havanın serinlediği 18:00–21:00 aralığı komşularımızın en çok kort kullanmak istediği altın saatlerdir. Bu dilimi tek kişilik top sektirme antrenmanları yerine 2 veya 4 komşumuzun birlikte keyif alabileceği maçlara ayırmak ve üst üste aynı dairede kalmasını önlemek istedik. Yine de o gün saat 15:00’e kadar boş kalan akşam saatleri herkese yeniden açılıyor; yani kort asla boş kalmıyor.',
  },
  {
    id: 'cancel-3h-30m',
    question: 'İptal için neden 3 saat ve son 30 dakika sınırı bulunuyor?',
    answer:
      'Günlük hayatın içinde planlar son anda değişebilir, bu çok doğal. Ancak maça 10–15 dakika kala iptal edildiğinde ne yazık ki başka bir komşumuz hazırlanıp korta yetişemiyor ve kort boş kalıyor. 3 saat öncesine kadar iptal kesinlikle ceza kapsamında değildir; 3 saat ile 30 dakika arasındaki geç iptal ise “en azından erken haber verelim ki başkası oynayabilsin” yaklaşımını teşvik eder. Ayrıca son 3 saat içinde alınan kayıtlarda 1 saat kalaya kadar (ilk 10 dakikada da yanlışlıkla açılanlar için) cezasız iptal kolaylığı vardır.',
  },
  {
    id: 'monthly-reset',
    question: 'Geç iptal ve No-Show hakları neden uyarı ile başlıyor ve her ayın 1’inde sıfırlanıyor?',
    answer:
      'Burası katı prosedürleri olan profesyonel bir tenis kulübü değil, komşuların bir arada spor yaptığı yaşam alanımız. İnsanlık hali unutkanlık veya aksilikler olabilir diye her ay 2 geç iptal ve 1 gelmeme (No-Show) için yalnızca nazik birer uyarı hakkı tanımladık. Kimsenin takvimden 30 gün saymasına gerek kalmaması için de her ayın 1’inde haklar otomatik olarak tertemiz sıfırlanıyor.',
  },
  {
    id: 'resident-required',
    question: '“Kortu kullananlardan en az biri daire sakini olmalı” kuralı neden kalıcı?',
    answer:
      'Komşularımızın dışarıdan arkadaşlarını veya misafirlerini davet edip maç yapması bizi mutlu eder; misafirliğe kesinlikle kapalı değiliz. Ancak sitemizin ortak alanının, ilgili daire sakini hiç katılmadan tamamen site dışından kişilere devredilmesi diğer sakinlerin kullanım hakkını daraltır. İlk tespitte yine komşuluk gereği uyarı verilir; ancak tekrarında aylık sıfırlama uygulanmamasının nedeni ortak alanımızın yalnızca site sakinlerimiz ve onların eşlik ettiği misafirleri için korunmasıdır.',
  },
  {
    id: 'walk-in-play',
    question: 'Kort boşken rezervasyon yapmadan oynayabilir miyiz?',
    answer:
      'Elbette! Kort boş duracağına keyifle tenis oynanmasını tercih ederiz. Takvimde boş görünen bir saatte rezervasyon açmadan da korta geçebilirsiniz. Tek ricamız, o saat için bir komşumuz uygulama üzerinden rezervasyon yaparsa kortu nezaketle rezervasyon sahibine devretmenizdir.',
  },
  {
    id: 'purpose-of-system',
    question: 'Bu kuralların ve takip sisteminin asıl amacı nedir?',
    answer:
      'Amacımız kesinlikle kimseye ceza yazmak ya da katı kurallarla keyif kaçırmak değil. Tek hedefimiz; kortun haber verilmeden boş kalmasını azaltmak, akşam saatlerini birkaç kişi yerine tüm siteye yaymak ve hakkını sormaya çekinen komşularımızın da sahadan gönül rahatlığıyla yararlanmasını sağlamaktır.',
  },
];

export function RulesView() {
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({
    [FAQ_ITEMS[0].id]: true,
  });

  const allExpanded = FAQ_ITEMS.every((item) => Boolean(openIds[item.id]));

  const toggleItem = (id: string) => {
    setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleAll = () => {
    if (allExpanded) {
      setOpenIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const item of FAQ_ITEMS) next[item.id] = true;
      setOpenIds(next);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex items-start gap-4 sm:gap-5">
        <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
          <BookOpen className="w-6 h-6 sm:w-7 sm:h-7" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <p className="text-sm font-semibold text-emerald-800">Soyak Siesta Site Düzenlemesi</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
            Tenis Kortu Kullanım ve Rezervasyon Kuralları
          </h1>
          <p className="text-base sm:text-[17px] text-slate-700 leading-relaxed">
            Korttan tüm daire sakinlerinin adil ve düzenli yararlanabilmesi için geçerli olan esaslar ve yaptırımlar aşağıdadır.
          </p>
        </div>
      </div>

      {/* Cezai Yaptırımlar — Kırmızı Vurgulu Tek Bölüm */}
      <section className="bg-red-50 border border-red-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-red-200 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-red-700 text-white flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-red-900">
              Cezai Yaptırımlar ve Kısıtlamalar
            </h2>
            <p className="text-sm sm:text-base text-red-800">
              Aşağıdaki üç ihlalde sistem ve site yönetimi tarafından yaptırım uygulanır:
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-red-200 bg-white/60">
          <div className="p-6 space-y-2">
            <h3 className="font-display text-base sm:text-lg font-bold text-red-800">
              1. Geç İptal (3 Saat – 30 Dk Arası)
            </h3>
            <p className="text-[15px] text-red-900 leading-relaxed">
              Başlangıca <strong className="font-bold tabular-nums">3 saatten az, 30 dakikadan fazla</strong> kala yapılan iptaller geç iptal sayılır (son 3 saatteki rezervasyonlarda sınır <strong className="font-bold tabular-nums">1 saattir</strong>).{' '}
              <strong className="font-bold tabular-nums">Her takvim ayında ilk 2 geç iptalde uyarı</strong> verilir; aynı ay içinde{' '}
              <strong className="font-bold underline decoration-red-400">
                3. tekrarda 1 hafta (7 gün) rezervasyon hakkı iptal edilir
              </strong>{' '}
              (haklar her ayın 1’inde sıfırlanır).
            </p>
          </div>

          <div className="p-6 space-y-2">
            <h3 className="font-display text-base sm:text-lg font-bold text-red-800">
              2. No-Show ve Son 30 Dk İptali
            </h3>
            <p className="text-[15px] text-red-900 leading-relaxed">
              Rezervasyona hiç gelmemek (güvenlik kontrolü veya komşu bildirimiyle tespit edilen) veya başlangıca{' '}
              <strong className="font-bold tabular-nums">30 dakikadan az</strong> kala iptal etmek No-Show sayılır.{' '}
              <strong className="font-bold tabular-nums">Her takvim ayında ilk seferde uyarı</strong> verilir; aynı ay içinde tekrarında{' '}
              <strong className="font-bold underline decoration-red-400">
                10 gün boyunca rezervasyon hakkı iptal edilir
              </strong>{' '}
              (her ayın 1’inde sıfırlanır).
            </p>
          </div>

          <div className="p-6 space-y-2">
            <h3 className="font-display text-base sm:text-lg font-bold text-red-800">
              3. Daire Sakini Zorunluluğu
            </h3>
            <p className="text-[15px] text-red-900 leading-relaxed">
              Kortu kullanan kişilerden en az birinin ilgili daire sakini olması zorunludur. Daire sakini olmadan kullanım tespit edilirse{' '}
              <strong className="font-bold">yalnızca ilk seferde uyarı</strong> yapılır (aylık sıfırlanmaz); sonraki her tekrarda{' '}
              <strong className="font-bold underline decoration-red-400">
                1 ay (30 gün) rezervasyon iptali ve yönetim inisiyatifiyle ücretli ceza
              </strong>{' '}
              uygulanır.
            </p>
          </div>
        </div>
      </section>

      {/* Rezervasyon ve Kort Kullanım Esasları — Tekrarsız Tek Liste */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
            Rezervasyon ve Kort Kullanım Esasları
          </h2>
        </div>

        <ol className="divide-y divide-slate-200">
          {GENERAL_RULES.map((rule) => (
            <li
              key={rule.number}
              className="grid grid-cols-1 sm:grid-cols-12 px-6 py-5 gap-2 sm:gap-5 items-baseline"
            >
              <div className="sm:col-span-4 flex items-baseline gap-2.5">
                <span className="font-mono text-sm font-semibold tabular-nums text-emerald-800">
                  {rule.number}.
                </span>
                <span className="font-display text-base sm:text-[17px] font-bold text-slate-900">
                  {rule.title}
                </span>
              </div>
              <p className="sm:col-span-8 text-base sm:text-[17px] text-slate-700 leading-relaxed">
                {rule.content}
              </p>
            </li>
          ))}
        </ol>
      </section>

      {/* Merak Edilenler — Kurallarımız Neden Var? */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 bg-emerald-50/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-800 text-white flex items-center justify-center shrink-0">
              <HelpCircle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                Merak Edilenler: Hangi Kural Neden Var?
              </h2>
              <p className="text-sm text-slate-600">
                Kurallarımızın arkasındaki komşuluk ve adalet mantığını kısaca paylaştık.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleAll}
            className="px-3.5 py-2 text-xs sm:text-sm font-semibold text-emerald-900 bg-white border border-emerald-200 rounded-lg hover:bg-emerald-100/70 transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 cursor-pointer"
          >
            {allExpanded ? 'Tümünü Kapat' : 'Tümünü Aç'}
          </button>
        </div>

        <div className="divide-y divide-slate-200">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = Boolean(openIds[item.id]);
            const panelId = `faq-panel-${item.id}`;
            const buttonId = `faq-btn-${item.id}`;
            return (
              <div key={item.id}>
                <button
                  id={buttonId}
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => toggleItem(item.id)}
                  className="w-full px-6 py-4 min-h-[52px] flex items-center justify-between gap-4 text-left hover:bg-slate-50/80 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-emerald-700 cursor-pointer"
                >
                  <span className="flex items-baseline gap-2.5">
                    <span className="font-mono text-xs font-semibold tabular-nums text-emerald-800 shrink-0">
                      {String(idx + 1).padStart(2, '0')}.
                    </span>
                    <span className="font-display text-base sm:text-[17px] font-semibold text-slate-900">
                      {item.question}
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-5 h-5 text-slate-500 shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-emerald-800' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {isOpen && (
                  <div
                    id={panelId}
                    role="region"
                    aria-labelledby={buttonId}
                    className="px-6 pb-5 pt-0.5 pl-6 sm:pl-12"
                  >
                    <p className="text-[15px] sm:text-base text-slate-700 leading-relaxed">
                      {item.answer}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
