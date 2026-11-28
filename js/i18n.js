// UI strings. Keys are referenced from index.html (data-i18n, data-i18n-attr) and from app.js via t().
export const STRINGS = {
  en: {
    "meta.title": "RailWatch: Thessaly's railways seen from space",
    "meta.description": "RailWatch reads Copernicus Sentinel-1 radar along the railways of Thessaly and flags stretches where the ground moved differently from its usual behaviour. Updated after every satellite pass.",
    "skip": "Skip to content",
    "nav.monitor": "Monitor",
    "nav.how": "How it works",
    "nav.case": "Thessaly 2021",
    "nav.data": "Data",
    "lang.label": "Language",

    "hero.title": "Thessaly's railways, seen from space",
    "hero.lede": "Every six days a Copernicus Sentinel-1 satellite passes over Larissa and measures ground motion to a few millimetres. RailWatch reads that motion along the track and points to stretches that moved differently from their usual behaviour.",
    "hero.latest": "Latest Sentinel-1 pass",
    "hero.latestNone": "Loading the latest pass…",
    "hero.processing": "27 Nov 2026, processing on Copernicus",
    "ctl.liveEmpty": "The first recent passes are being processed on Copernicus Data Space and will appear here automatically. Meanwhile, open the archive or the Thessaly 2021 case.",

    "ctl.railway": "Railway",
    "ctl.period": "Period",
    "ctl.src.live": "Recent passes",
    "ctl.src.archive": "Archive",
    "ctl.src.case": "Thessaly 2021",
    "ctl.liveHint": "Processed on Copernicus Data Space after each pass of Sentinel-1 track 102.",
    "ctl.archiveHint": "COMET LiCSAR interferograms of the same track, 2016 to January 2024. Loading takes 10–30 seconds.",
    "ctl.caseHint": "The March 2021 earthquake sequence near Tyrnavos, with the February controls used in the research.",
    "ctl.archiveDate": "Pass date",
    "ctl.archiveDays": "Interval",
    "ctl.days": "{n} days",
    "ctl.show": "Show",
    "ctl.archiveGo": "Load this period",
    "ctl.view.los": "Displacement",
    "ctl.view.coh": "Coherence",
    "ctl.view.pha": "Fringes",
    "ctl.opacity": "Layer opacity",

    "status.loading": "Loading Sentinel-1 data…",
    "status.loadingN": "Loading Sentinel-1 data: {done} of {total} files",
    "status.error": "This period could not be loaded. Try another date.",
    "status.noControls": "No earlier passes of the same length are available, so the excess over controls cannot be computed for this period.",
    "status.noPair": "No Sentinel-1 pair of this length ends near that date. Pick another date or interval.",

    "sum.period": "Period",
    "sum.usable": "Points with usable radar phase",
    "sum.three": "500 m comparisons with three controls",
    "sum.exceeded": "Exceeded all three controls",
    "sum.coh": "Coherence below all earlier values",
    "sum.of": "of {n}",
    "sum.points": "points",
    "sum.controls": "Controls: {list}",
    "sum.flag.none": "No stretch moved beyond its usual range in this period.",
    "sum.flag.some": "{n} stretches moved beyond everything seen in the three previous periods. The largest excess is {cm} cm.",

    "chart.los": "Ground motion along the line, cm",
    "chart.losSub": "Toward the satellite is positive. Centred on the line's median. Shaded where the radar phase is unusable.",
    "chart.exc": "500 m difference above the largest earlier difference, cm",
    "chart.coh": "Coherence drop below the lowest earlier value",
    "chart.key.hit": "Above all 3 controls",
    "chart.key.weak": "Above 1–2 available controls",
    "chart.key.in": "Within the usual range",
    "chart.key.below": "Below every earlier value",
    "chart.key.above": "Within or above history",
    "chart.desc": "Profile of the selected railway. Use the left and right arrow keys to move along the line.",
    "chart.km": "km {km}",
    "chart.noPhase": "no usable phase",

    "pt.title": "km {km}, {ref}",
    "pt.hint": "Move along the chart, or focus it and use the arrow keys.",
    "pt.disp": "Displacement",
    "pt.los": "Line of sight",
    "pt.diff": "Difference to km {km}",
    "pt.excess": "Above largest control",
    "pt.controls": "Usable controls",
    "pt.ofThree": "{n} of 3",
    "pt.coh": "Coherence",
    "pt.event": "This period",
    "pt.med": "History median − now",
    "pt.min": "History minimum − now",
    "pt.map": "Show on map",
    "pt.v.noPhase": "No usable radar phase at one or both ends of this 500 m stretch.",
    "pt.v.noCtrl": "Motion measured, but no earlier period is usable here for comparison.",
    "pt.v.hit": "This 500 m stretch moved {cm} cm more than in any of the three previous periods.",
    "pt.v.weak": "Above {n} available earlier period(s) by {cm} cm. With fewer than three controls this is weak evidence.",
    "pt.v.in": "This 500 m stretch stayed within its usual range.",
    "pt.v.coh": "Radar coherence fell below every earlier value: the surface may have changed.",

    "map.legend.los": "Line-of-sight motion relative to the area median. Masked where coherence is below 0.30.",
    "map.legend.los.away": "away from satellite",
    "map.legend.los.toward": "toward",
    "map.legend.coh": "Radar coherence. Low values mean surface change, water, vegetation or noise.",
    "map.legend.coh.low": "0, signal lost",
    "map.legend.coh.high": "1, stable",
    "map.legend.pha": "Each colour cycle is 2.8 cm of line-of-sight motion. Tight rings mean steep change.",
    "map.legend.pha.cycle": "one cycle = 2.8 cm",
    "map.key.rail": "Railway",
    "map.key.flag": "Flagged 500 m stretch",
    "map.key.epi": "Epicentre, M 5.5+",
    "map.rebuilding": "under reconstruction after Storm Daniel (2023)",

    "how.title": "How it works",
    "how.1.t": "A radar satellite measures the ground",
    "how.1.p": "Sentinel-1 sends microwaves and records the echo. Comparing two passes six days apart shows how far each 100 m patch of ground moved toward or away from the satellite, to a few millimetres, day or night and through cloud.",
    "how.2.t": "RailWatch walks the line",
    "how.2.p": "Every 100 m along the railway it compares two points 500 m apart. Neighbouring ground normally moves together; a stretch that pulls apart can mean settlement, a landslide or earthquake damage.",
    "how.3.t": "Each stretch is compared with itself",
    "how.3.p": "The difference is checked against the same stretch in the three previous periods of the same length. Only motion beyond everything seen there is flagged, in centimetres, with the number of usable controls.",
    "how.4.t": "Coherence shows surface change",
    "how.4.p": "Where the ground surface itself changes, the radar loses coherence. A drop below every earlier value is shown separately, because it says something changed but not how far the ground moved.",
    "how.note": "RailWatch helps engineers decide where to look first. It does not score damage and does not certify a line as safe.",

    "case.title": "Test case: Thessaly earthquakes, March 2021",
    "case.lede": "A magnitude 6.3 earthquake struck near Tyrnavos on 3 March 2021, followed by strong aftershocks. The research run applied the frozen rule to a 79.5 km railway near Larissa using the same Sentinel-1 track.",
    "case.open": "Open this period in the monitor",
    "case.chart": "Share of three-control comparisons where the earthquake period exceeded all three February controls",
    "case.chartNote": "Exceeding three controls does not establish statistical significance: the controls share acquisitions and time spans.",
    "case.t.interval": "2021 period",
    "case.t.usable": "Usable points of 795",
    "case.t.controls": "Comparisons with 1 / 2 / 3 controls",
    "case.t.exceeded": "Exceeded all three",
    "case.t.coh": "Coherence below all three",
    "case.check": "Processing check: on the public Ridgecrest, California stack, the pipeline matched the published event interferogram with correlation 0.999996 and a median difference of 0.012 cm over 1.6 million pixels.",

    "limits.title": "What RailWatch does not claim",
    "limits.1": "There is no damage score and no validated alarm threshold. Existing labels are too sparse to calibrate a probability of track damage.",
    "limits.2": "Radar pixels are about 100 m across, so they describe the ground around the track, not the rails themselves.",
    "limits.3": "One viewing direction measures motion along the line of sight only, not the full movement vector.",
    "limits.4": "Overlapping 500 m comparisons are not independent, and counts of samples are not counts of incidents.",
    "limits.5": "Where damage destroys the radar surface, coherence is lost and the displacement there is unknown.",

    "next.title": "Next steps",
    "next.1": "Replay quiet periods to learn how often ordinary weeks exceed their controls, before choosing any alarm threshold.",
    "next.2": "Compare with the European Ground Motion Service and GNSS stations.",
    "next.3": "Add the descending Sentinel-1 track to see motion from a second direction.",
    "next.4": "Test the method on the Storm Daniel floods of September 2023 along the Larissa–Volos line.",

    "data.title": "European space data behind RailWatch",
    "data.s1.t": "Copernicus Sentinel-1",
    "data.s1.p": "C-band radar from Sentinel-1C and 1D, ascending track 102, every 6 days. Recent pairs are processed on Copernicus Data Space Ecosystem with the ESA APEx openEO service sentinel1_sar_interferogram (ESA SNAP).",
    "data.s2.t": "Copernicus Sentinel-2",
    "data.s2.p": "The map background is the Sentinel-2 cloudless 2020 mosaic by EOX, built from Copernicus Sentinel-2 imagery.",
    "data.archive.t": "Sentinel-1 archive",
    "data.archive.p": "Interferograms from 2016 to January 2024 come from COMET LiCSAR, which processes Copernicus Sentinel-1 data (CC BY 4.0).",
    "data.osm.t": "Railways and earthquakes",
    "data.osm.p": "Railway geometry © OpenStreetMap contributors. Epicentres from USGS.",
    "data.repo": "Source code and the daily processing job are on GitHub.",
    "data.updated": "Recent data updated {date}.",

    "foot": "RailWatch is a CASSINI Hackathon prototype built on Copernicus data from the EU Space Programme.",

    "unit.cm": "{v} cm",
    "na": "n/a",
    "ago.today": "today",
    "ago.1": "1 day ago",
    "ago.n": "{n} days ago"
  },

  uk: {
    "meta.title": "RailWatch: залізниці Фессалії з космосу",
    "meta.description": "RailWatch читає радарні дані Copernicus Sentinel-1 уздовж залізниць Фессалії й позначає ділянки, де земля рухалась інакше, ніж зазвичай. Оновлюється після кожного прольоту супутника.",
    "skip": "Перейти до змісту",
    "nav.monitor": "Монітор",
    "nav.how": "Як це працює",
    "nav.case": "Фессалія 2021",
    "nav.data": "Дані",
    "lang.label": "Мова",

    "hero.title": "Залізниці Фессалії з космосу",
    "hero.lede": "Кожні шість днів супутник Copernicus Sentinel-1 пролітає над Ларисою й вимірює рух землі з точністю до кількох міліметрів. RailWatch читає цей рух уздовж колії й показує ділянки, які зрушили інакше, ніж зазвичай.",
    "hero.latest": "Останній проліт Sentinel-1",
    "hero.latestNone": "Завантажую останній проліт…",
    "hero.processing": "27 лист 2026, обробляється в Copernicus",
    "ctl.liveEmpty": "Перші свіжі прольоти зараз обробляються на Copernicus Data Space і з'являться тут автоматично. Поки що відкрий архів або випадок Фессалії 2021.",

    "ctl.railway": "Залізниця",
    "ctl.period": "Період",
    "ctl.src.live": "Останні прольоти",
    "ctl.src.archive": "Архів",
    "ctl.src.case": "Фессалія 2021",
    "ctl.liveHint": "Обробляється на Copernicus Data Space після кожного прольоту Sentinel-1 над орбітою 102.",
    "ctl.archiveHint": "Інтерферограми COMET LiCSAR тієї ж орбіти, з 2016 до січня 2024 року. Завантаження триває 10–30 секунд.",
    "ctl.caseHint": "Серія землетрусів біля Тирнавоса в березні 2021 року з лютневими контролями, як у дослідженні.",
    "ctl.archiveDate": "Дата прольоту",
    "ctl.archiveDays": "Інтервал",
    "ctl.days": "{n} днів",
    "ctl.show": "Показати",
    "ctl.archiveGo": "Завантажити період",
    "ctl.view.los": "Зміщення",
    "ctl.view.coh": "Когерентність",
    "ctl.view.pha": "Смуги",
    "ctl.opacity": "Прозорість шару",

    "status.loading": "Завантажую дані Sentinel-1…",
    "status.loadingN": "Завантажую дані Sentinel-1: {done} з {total} файлів",
    "status.error": "Не вдалося завантажити цей період. Спробуй іншу дату.",
    "status.noControls": "Немає попередніх прольотів такої ж тривалості, тому перевищення над контролями для цього періоду не порахувати.",
    "status.noPair": "Немає пари знімків Sentinel-1 такої тривалості біля цієї дати. Обери іншу дату або інтервал.",

    "sum.period": "Період",
    "sum.usable": "Точки з придатною радарною фазою",
    "sum.three": "Порівняння 500 м із трьома контролями",
    "sum.exceeded": "Перевищили всі три контролі",
    "sum.coh": "Когерентність нижча за всі попередні",
    "sum.of": "з {n}",
    "sum.points": "точок",
    "sum.controls": "Контролі: {list}",
    "sum.flag.none": "У цьому періоді жодна ділянка не вийшла за свої звичні межі.",
    "sum.flag.some": "{n} ділянок зрушили більше, ніж будь-коли за три попередні періоди. Найбільше перевищення: {cm} см.",

    "chart.los": "Рух землі вздовж лінії, см",
    "chart.losSub": "Плюс означає рух до супутника. Відносно медіани лінії. Заштриховано там, де радарна фаза непридатна.",
    "chart.exc": "Різниця на 500 м понад найбільшу попередню, см",
    "chart.coh": "Падіння когерентності нижче за найменше попереднє значення",
    "chart.key.hit": "Понад усі 3 контролі",
    "chart.key.weak": "Понад 1–2 наявні контролі",
    "chart.key.in": "У звичних межах",
    "chart.key.below": "Нижче за всі попередні",
    "chart.key.above": "У межах історії або вище",
    "chart.desc": "Профіль обраної залізниці. Стрілками вліво й вправо можна рухатися вздовж лінії.",
    "chart.km": "км {km}",
    "chart.noPhase": "фаза непридатна",

    "pt.title": "км {km}, {ref}",
    "pt.hint": "Веди курсором по графіку або виділи його й користуйся стрілками.",
    "pt.disp": "Зміщення",
    "pt.los": "Уздовж променя радара",
    "pt.diff": "Різниця з км {km}",
    "pt.excess": "Понад найбільший контроль",
    "pt.controls": "Придатні контролі",
    "pt.ofThree": "{n} з 3",
    "pt.coh": "Когерентність",
    "pt.event": "Цей період",
    "pt.med": "Медіана історії − зараз",
    "pt.min": "Мінімум історії − зараз",
    "pt.map": "Показати на мапі",
    "pt.v.noPhase": "На одному чи обох кінцях цієї ділянки 500 м радарна фаза непридатна.",
    "pt.v.noCtrl": "Рух виміряно, але порівняти немає з чим: жоден попередній період тут непридатний.",
    "pt.v.hit": "Ця ділянка 500 м зрушила на {cm} см більше, ніж у будь-якому з трьох попередніх періодів.",
    "pt.v.weak": "Понад {n} наявн. попередні періоди на {cm} см. Менше трьох контролів означає слабкий доказ.",
    "pt.v.in": "Ця ділянка 500 м лишилась у своїх звичних межах.",
    "pt.v.coh": "Радарна когерентність упала нижче за всі попередні значення: поверхня могла змінитися.",

    "map.legend.los": "Рух уздовж променя радара відносно медіани ділянки. Приховано, де когерентність нижча за 0.30.",
    "map.legend.los.away": "від супутника",
    "map.legend.los.toward": "до супутника",
    "map.legend.coh": "Радарна когерентність. Низькі значення означають зміну поверхні, воду, рослинність або шум.",
    "map.legend.coh.low": "0, сигнал втрачено",
    "map.legend.coh.high": "1, стабільно",
    "map.legend.pha": "Кожен колірний цикл означає 2.8 см руху вздовж променя радара. Щільні кільця означають різку зміну.",
    "map.legend.pha.cycle": "один цикл = 2.8 см",
    "map.key.rail": "Залізниця",
    "map.key.flag": "Позначена ділянка 500 м",
    "map.key.epi": "Епіцентр, M 5.5+",
    "map.rebuilding": "відбудовується після шторму «Даніель» (2023)",

    "how.title": "Як це працює",
    "how.1.t": "Радарний супутник вимірює землю",
    "how.1.p": "Sentinel-1 посилає мікрохвилі й записує відлуння. Порівняння двох прольотів з інтервалом у шість днів показує, наскільки кожна ділянка 100 м зрушила до супутника чи від нього, з точністю до міліметрів, удень і вночі та крізь хмари.",
    "how.2.t": "RailWatch проходить уздовж колії",
    "how.2.p": "Кожні 100 м уздовж залізниці він порівнює дві точки на відстані 500 м. Сусідні ділянки землі зазвичай рухаються разом. Якщо ділянка «розходиться», це може бути просідання, зсув або наслідки землетрусу.",
    "how.3.t": "Кожну ділянку порівнюють із нею самою",
    "how.3.p": "Різницю перевіряють проти тієї ж ділянки в трьох попередніх періодах такої ж тривалості. Позначається лише рух, більший за все, що там траплялося, у сантиметрах і з кількістю придатних контролів.",
    "how.4.t": "Когерентність показує зміну поверхні",
    "how.4.p": "Коли змінюється сама поверхня землі, радар втрачає когерентність. Падіння нижче за всі попередні значення показано окремо: воно каже, що щось змінилося, але не каже, наскільки зрушила земля.",
    "how.note": "RailWatch допомагає інженерам вирішити, куди дивитися насамперед. Він не оцінює пошкоджень і не засвідчує, що лінія безпечна.",

    "case.title": "Тестовий випадок: землетруси у Фессалії, березень 2021",
    "case.lede": "3 березня 2021 року біля Тирнавоса стався землетрус магнітудою 6.3, за ним пішли сильні афтершоки. У дослідженні правило застосували до 79.5 км залізниці біля Лариси на тій самій орбіті Sentinel-1.",
    "case.open": "Відкрити цей період у моніторі",
    "case.chart": "Частка порівнянь із трьома контролями, де період землетрусу перевищив усі три лютневі контролі",
    "case.chartNote": "Перевищення трьох контролів ще не означає статистичної значущості: контролі мають спільні знімки й часові проміжки.",
    "case.t.interval": "Період 2021",
    "case.t.usable": "Придатні точки з 795",
    "case.t.controls": "Порівняння з 1 / 2 / 3 контролями",
    "case.t.exceeded": "Перевищили всі три",
    "case.t.coh": "Когерентність нижча за всі три",
    "case.check": "Перевірка обробки: на публічному наборі даних з Рідж-Кресту (Каліфорнія) результат збігся з опублікованою інтерферограмою з кореляцією 0.999996 і медіанною різницею 0.012 см на 1.6 мільйона пікселів.",

    "limits.title": "Чого RailWatch не стверджує",
    "limits.1": "Немає оцінки пошкоджень і перевіреного порогу тривоги. Наявних підтверджених випадків замало, щоб відкалібрувати ймовірність пошкодження колії.",
    "limits.2": "Радарний піксель має близько 100 м, тож він описує землю навколо колії, а не самі рейки.",
    "limits.3": "Один напрям огляду вимірює рух лише вздовж променя радара, а не повний вектор руху.",
    "limits.4": "Порівняння по 500 м перекриваються й не є незалежними, а кількість точок не дорівнює кількості інцидентів.",
    "limits.5": "Там, де пошкодження руйнує радарну поверхню, когерентність втрачається, і зміщення там невідоме.",

    "next.title": "Наступні кроки",
    "next.1": "Прогнати спокійні періоди, щоб дізнатися, як часто звичайні тижні перевищують свої контролі, перш ніж обирати поріг тривоги.",
    "next.2": "Порівняти з Європейською службою моніторингу руху ґрунту (EGMS) і станціями GNSS.",
    "next.3": "Додати низхідну орбіту Sentinel-1, щоб бачити рух з другого напрямку.",
    "next.4": "Перевірити метод на повенях шторму «Даніель» у вересні 2023 року вздовж лінії Лариса–Волос.",

    "data.title": "Європейські космічні дані в RailWatch",
    "data.s1.t": "Copernicus Sentinel-1",
    "data.s1.p": "Радар C-діапазону супутників Sentinel-1C і 1D, висхідна орбіта 102, кожні 6 днів. Свіжі пари обробляються на Copernicus Data Space Ecosystem сервісом ESA APEx openEO sentinel1_sar_interferogram (ESA SNAP).",
    "data.s2.t": "Copernicus Sentinel-2",
    "data.s2.p": "Фон мапи — безхмарна мозаїка Sentinel-2 cloudless 2020 від EOX, зібрана зі знімків Copernicus Sentinel-2.",
    "data.archive.t": "Архів Sentinel-1",
    "data.archive.p": "Інтерферограми з 2016 до січня 2024 року — від COMET LiCSAR, який обробляє дані Copernicus Sentinel-1 (CC BY 4.0).",
    "data.osm.t": "Залізниці й землетруси",
    "data.osm.p": "Геометрія залізниць © учасники OpenStreetMap. Епіцентри — USGS.",
    "data.repo": "Код і щоденна обробка даних — на GitHub.",
    "data.updated": "Свіжі дані оновлено {date}.",

    "foot": "RailWatch — прототип хакатону CASSINI на даних Copernicus Космічної програми ЄС.",

    "unit.cm": "{v} см",
    "na": "н/д",
    "ago.today": "сьогодні",
    "ago.1": "1 день тому",
    "ago.n": "{n} дн. тому"
  }
};

const MONTHS = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  uk: ["січ", "лют", "бер", "квіт", "трав", "черв", "лип", "серп", "вер", "жовт", "лист", "груд"]
};

export function pickLang() {
  const q = new URLSearchParams(location.search).get("lang");
  if (q === "en" || q === "uk") return q;
  const saved = localStorage.getItem("railwatch.lang");
  if (saved === "en" || saved === "uk") return saved;
  return (navigator.language || "").toLowerCase().startsWith("uk") ? "uk" : "en";
}

export function makeT(lang) {
  const dict = STRINGS[lang] || STRINGS.en;
  return (key, vars = {}) => {
    let s = dict[key] ?? STRINGS.en[key] ?? key;
    for (const k in vars) s = s.replaceAll(`{${k}}`, vars[k]);
    return s;
  };
}

// "2026-11-27" -> "27 Nov 2026" / "27 лист 2026"
export function fmtDate(iso, lang, withYear = true) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[lang][m - 1]}${withYear ? " " + y : ""}`;
}
export function fmtRange(a, b, lang) {
  const sameYear = a.slice(0, 4) === b.slice(0, 4);
  return `${fmtDate(a, lang, !sameYear)} – ${fmtDate(b, lang)}`;
}

export function applyStatic(t, lang) {
  document.documentElement.lang = lang;
  document.title = t("meta.title");
  document.querySelector('meta[name="description"]').setAttribute("content", t("meta.description"));
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-attr]").forEach((el) => {
    for (const pair of el.dataset.i18nAttr.split(";")) {
      const [attr, key] = pair.split(":");
      el.setAttribute(attr, t(key));
    }
  });
}
