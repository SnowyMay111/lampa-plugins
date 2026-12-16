/*
 * Кнопка «Лучшая раздача» на карточке фильма и сериала.
 *
 * Человек выбирает пожелания (качество, HDR, Dolby Vision, язык озвучки, субтитры, сезон),
 * плагин ищет раздачи через парсер самой Лампы, выбирает лучшую (LW.score), запускает её
 * через TorrServer и перед просмотром проверяет скорость (LW.speed): хватит ли её на плавное
 * воспроизведение. Если не хватает, объясняет, что поможет, и предлагает версию полегче.
 *
 * Все окна рассчитаны на пульт: фокус и OK, без мыши и клавиатуры.
 */
if (window.lampa_watch_loaded) return;
window.lampa_watch_loaded = true;

var S = LW.score;
var SP = LW.speed;
var LL = LW.list;

var STORE_WISHES = 'lw_wishes';
var STORE_LINE = 'lw_line_peak'; // самая большая скорость из замеров: по ней настраивается TorrServer
var STORE_CAP = 'lw_line_cap';   // предел интернета для прикидки лагов
var CAP_SEEDERS = 15;            // со скольких подключённых раздающих медленная скорость говорит об интернете, а не о раздаче
var STORE_SORT = 'lw_sort';
var STORE_PREFETCH = 'lw_prefetch';
var PAGE = 40; // сколько раздач показываем сразу, остальные по кнопке «Показать ещё»
var CFG = window.lampa_watch_config || {}; // для тестов: сокращает паузы
var PENDING_TTL = 110000; // дольше этого торрент не ждём: Лампа сама сдаётся через 90 секунд
var MEASURE_MS = CFG.measureMs || 12000;
var WARMUP_MS = CFG.warmup === undefined ? 3000 : CFG.warmup;
var TICK_MS = CFG.interval || 1000;
var SETTLE_MS = CFG.settle === undefined ? 150 : CFG.settle;
var PREFETCH_DELAY = CFG.prefetchDelay === undefined ? 2000 : CFG.prefetchDelay; // даём карточке отрисоваться, потом ищем
var PREFETCH_TTL = 10 * 60 * 1000;   // найденное заранее считаем свежим 10 минут
var JOIN_MS = CFG.joinMs || 20000;   // к поиску, который идёт дольше, не присоединяемся: его мог молча отменить Parser.clear
var PARSER_GUARD_MS = CFG.parserGuardMs || 60000; // дольше этого ответа парсера не ждём
var TPB_GRACE_MS = CFG.tpbGraceMs === undefined ? 2000 : CFG.tpbGraceMs; // сколько ждём Pirate Bay, когда у парсера уже есть что показать
var MISSING_MS = CFG.missingMs === undefined ? 3500 : CFG.missingMs; // через сколько говорим, что нужной серии в раздаче нет

var pending = null;       // запуск, начатый нами: ждём список файлов и нажимаем нужный
var cancelMeasure = null; // остановить идущий замер
var runId = 0;            // номер поиска: поздний ответ отменённого поиска игнорируется
var listModal = null;     // параметры открытого окна со списком: по ним его можно перерисовать на месте
var found = {};           // что парсер вернул заранее: ключ «фильм|сезон|запрос» → { at, json }
var inflight = {};        // поиски, которые идут прямо сейчас: ключ → ожидающие ответа

// ---------------------------------------------------------------- тексты и варианты

var TXT = {
    button: 'Лучшая раздача',
    wishesTitle: 'Что хотим смотреть',
    go: 'Найти и смотреть',
    showList: 'Все раздачи',
    standardList: 'Обычный список Лампы',
    refine: 'Уточнить поиск',
    refineTitle: 'Что искать',
    listKicker: 'Все раздачи',
    sortLabel: 'Сортировка',
    sortTitle: 'Сортировка',
    filters: 'Фильтры',
    filtersTitle: 'Фильтры',
    anyValue: 'Любое',
    junk: 'Камрипы и чужие фильмы',
    junkShown: 'Показаны',
    junkHidden: 'Скрыты',
    resetFilters: 'Сбросить фильтры',
    more: 'Показать ещё',
    emptyFilters: 'Под эти фильтры ничего нет. Сбросьте фильтры или поменяйте их.',
    emptyJunk: 'Подходящих раздач нет. В фильтрах можно показать камрипы и чужие фильмы.',
    legend: 'Цветная точка справа — прикидка по числу раздающих: зелёная пойдёт плавно, жёлтая на грани, оранжевая скорее будет лагать, красная не рекомендуется. Точнее покажет замер при запуске.',
    viewed: 'Смотрели',
    bestMark: 'Лучшая',
    searching: 'Ищу раздачи',
    searchingSub: 'Собираю раздачи, потом выберу лучшую',
    tpbError: 'Pirate Bay не ответил',
    parserSilent: 'Парсер не ответил, показываю раздачи с Pirate Bay',
    nothing: 'Ничего не нашлось',
    parserSub: 'Парсер не отвечает или не настроен. Кнопка ниже сама проверит доступные парсеры и подберёт рабочие, потом поиск повторится.',
    nothingSub: 'Парсер ничего не вернул или все раздачи не подошли. Попробуйте поменять пожелания или откройте обычный список.',
    parserError: 'Парсер не ответил',
    fixParser: 'Подобрать парсер',
    best: 'Лучшая раздача',
    chosen: 'Выбранная раздача',
    launch: 'Запустить',
    others: 'Другие раздачи',
    changeWishes: 'Пожелания',
    back: 'Назад',
    checking: 'Проверяю скорость',
    checkingSub: 'TorrServer качает начало файла, смотрю, хватит ли скорости',
    skip: 'Пропустить и запустить',
    anyway: 'Всё равно смотреть',
    watch: 'Смотреть',
    lighter: 'Взять версию полегче',
    lighterShort: 'Версия полегче',
    cancel: 'Отмена',
    otherRelease: 'Другая раздача',
    nextMissing: 'В этой раздаче нет серии ',
    foundAhead: 'Раздачи найдены заранее',
    reserveGo: 'Накопить запас и смотреть',
    now: 'Запустить сразу',
    reserveNeed: 'Нужен запас перед стартом',
    reserveKicker: 'Запас перед стартом',
    reserveTitle: 'Копим запас',
    reserveNow: 'Начать сейчас',
    reserveSaved: 'накоплено',
    reserveSpeed: 'скорость',
    reserveEta: 'до старта',
    reserveCapNote: 'Предел задаёт настройка предзагрузки TorrServer: больше он копить не станет.'
};

var OPTIONS = {
    source: [['all', 'Везде'], ['tpb', 'Pirate Bay'], ['local', 'Русские и украинские']],
    quality: [['2160', '4K'], ['1080', '1080p'], ['720', '720p'], ['any', 'Любое']],
    hdr: [['any', 'Не важно'], ['yes', 'Нужен'], ['no', 'Не нужен']],
    dv: [['any', 'Не важно'], ['yes', 'Нужен'], ['no', 'Не нужен']],
    lang: [['any', 'Любой'], ['ru', 'Русский'], ['uk', 'Украинский'], ['en', 'Английский'], ['orig', 'Оригинал'], ['de', 'Немецкий'], ['fr', 'Французский'], ['es', 'Испанский'], ['it', 'Итальянский'], ['pl', 'Польский'], ['ja', 'Японский'], ['ko', 'Корейский']],
    voice: [['any', 'Любой'], ['dub', 'Дубляж'], ['mvo', 'Многоголосая']],
    subs: [['any', 'Не важно'], ['yes', 'Нужны']],
    seeds: [[1, '1'], [3, '3'], [5, '5'], [10, '10'], [20, '20']],
    instant: [[false, 'Показать выбор'], [true, 'Запускать сразу']]
};

var ROW_LABEL = {
    source: 'Где искать', quality: 'Качество', hdr: 'HDR', dv: 'Dolby Vision', lang: 'Язык озвучки', voice: 'Тип озвучки',
    subs: 'Субтитры', seeds: 'Раздающих не меньше', season: 'Сезон', episode: 'Серия', instant: 'После поиска'
};

var LANG_NAME = {};

OPTIONS.lang.forEach(function (o) { LANG_NAME[o[0]] = o[1]; });

var CHECK_NAME = {
    quality: function (c) { return 'Качество ' + c.wanted; },
    hdr: function (c) { return c.wanted; },
    dv: function (c) { return c.wanted; },
    lang: function (c) { return 'Озвучка: ' + (LANG_NAME[c.wanted] || c.wanted).toLowerCase(); },
    voice: function (c) { return c.wanted === 'dub' ? 'Дубляж' : 'Многоголосая озвучка'; },
    subs: function () { return 'Субтитры'; },
    season: function (c) { return 'Сезон ' + c.wanted; },
    episode: function (c) { return 'Серия ' + c.wanted; }
};

var VERDICT = {
    smooth: { cls: 'smooth', head: 'Пойдёт плавно', mark: '✓' },
    edge: { cls: 'edge', head: 'На грани: возможны подвисания', mark: '≈' },
    lag: { cls: 'lag', head: 'Скорее всего будет лагать', mark: '!' },
    bad: { cls: 'bad', head: 'Не рекомендую: будет лагать', mark: '✕' },
    unknown: { cls: 'edge', head: 'Скорость измерить не удалось', mark: '?' }
};

var TIPS = {
    fewSeeds: function () { return 'Мало раздающих: скорость нестабильна. Подождите пару минут или возьмите раздачу, где раздающих больше.'; },
    fewPeers: function () { return 'К раздаче подключилось мало узлов. Проверьте, что в настройках TorrServer включены DHT и обмен узлами (PEX).'; },
    lighter: function () { return 'Возьмите версию полегче, например 1080p вместо 4K: она потянет вашу скорость.'; },
    wait: function (v) { return 'Если запустить и подождать около ' + v.waitMin + ' мин, запас накопится и дальше пойдёт без пауз.'; },
    cache: function () { return 'Увеличьте кэш TorrServer (в его настройках «Размер кэша» 512 МБ и больше): запас буфера сгладит провалы скорости.'; },
    wired: function () { return 'Для такого тяжёлого файла нужна быстрая сеть: проводное подключение или Wi-Fi 5 ГГц и на телевизоре, и на компьютере с TorrServer.'; },
    otherDownloads: function () { return 'Закройте другие загрузки и VPN на компьютере с TorrServer: они забирают скорость.'; },
    reserveCap: function (v, rs) { return 'TorrServer копит запас только до ' + S.formatSize(rs.cap) + ', а нужно около ' + S.formatSize(rs.r.bytes) + '. Увеличьте кеш и предзагрузку в настройках TorrServer (кнопка «Настроить TorrServer»).'; }
};

// ---------------------------------------------------------------- вспомогательное

function L() {
    return window.Lampa;
}

function log(msg) {
    try { if (window.console) console.log('[lampa-watch] ' + msg); } catch (e) {}

    // log зовут только при сбоях: они же попадают в «Диагностику»
    if (LW.health) LW.health.note('watch', msg);
}

function noty(text) {
    try { L().Noty.show(text); } catch (e) {}
}

// Название раздачи и трекер пишет кто угодно, а Лампа вставляет часть текстов как HTML (например, в меню Select).
// Меняем символы разметки на похожие: тег или выход из атрибута из них уже не собрать.
function safeItem(item) {
    if (item) {
        ['Title', 'title', 'Tracker'].forEach(function (k) {
            if (typeof item[k] === 'string') item[k] = item[k].replace(/</g, '‹').replace(/>/g, '›').replace(/"/g, '”');
        });
    }

    return item;
}

function shortText(s, n) {
    s = (s || '') + '';

    return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

function optionLabel(key, value) {
    var list = OPTIONS[key] || [];
    var i;

    for (i = 0; i < list.length; i++) {
        if (list[i][0] === value) return list[i][1];
    }

    return String(value);
}

function loadWishes() {
    var saved = null;

    try { saved = L().Storage.get(STORE_WISHES, ''); } catch (e) {}

    if (typeof saved === 'string') {
        try { saved = JSON.parse(saved); } catch (e2) { saved = null; }
    }

    var w = S.merge(S.DEFAULT_WISHES, saved || {});

    w.season = 0;
    w.episode = 0;

    w.line = storedNumber(STORE_CAP);

    return w;
}

function storedNumber(key) {
    try { return parseFloat(L().Storage.get(key, 0)) || 0; } catch (e) { return 0; }
}

function saveWishes(w) {
    var copy = S.merge(w, {});

    delete copy.season;
    delete copy.episode;
    delete copy.line;

    try { L().Storage.set(STORE_WISHES, JSON.stringify(copy)); } catch (e) {}
}

function seasonList(movie) {
    var out = [];

    (movie.seasons || []).forEach(function (s) {
        if (s && s.season_number > 0) out.push({ n: s.season_number, episodes: s.episode_count || 0, air: s.air_date || '' });
    });

    if (!out.length && movie.number_of_seasons) {
        var i;

        for (i = 1; i <= movie.number_of_seasons; i++) out.push({ n: i, episodes: 0 });
    }

    return out;
}

function searchText(movie, season) {
    var Storage = L().Storage;
    var year = ((movie.first_air_date || movie.release_date || '0000') + '').slice(0, 4);
    var combos = {
        df: movie.original_title || movie.original_name,
        df_year: (movie.original_title || movie.original_name) + ' ' + year,
        df_lg: (movie.original_title || movie.original_name) + ' ' + (movie.title || movie.name),
        df_lg_year: (movie.original_title || movie.original_name) + ' ' + (movie.title || movie.name) + ' ' + year,
        lg: movie.title || movie.name,
        lg_year: (movie.title || movie.name) + ' ' + year,
        lg_df: (movie.title || movie.name) + ' ' + (movie.original_title || movie.original_name),
        lg_df_year: (movie.title || movie.name) + ' ' + (movie.original_title || movie.original_name) + ' ' + year
    };
    var suffix = season > 0 ? ' S' + (season < 10 ? '0' : '') + season : '';
    var base = combos[Storage.field('parse_lang')] || movie.original_title || movie.original_name || movie.title || movie.name;

    return {
        search: base + suffix,
        search_one: (movie.title || movie.name) + suffix,
        search_two: (movie.original_title || movie.original_name || '') + suffix
    };
}

function searchObject(movie, season, query) {
    var s = searchText(movie, season);

    if (query) s = { search: query, search_one: query, search_two: query };

    return { url: '', title: L().Lang.translate('title_torrents'), component: 'torrents', search: s.search, search_one: s.search_one, search_two: s.search_two, movie: movie, page: 1 };
}

function openStandardList(movie, season) {
    try { L().Modal.close(); } catch (e) {}

    L().Activity.push(searchObject(movie, season));
}

function closeModal() {
    try { L().Modal.close(); } catch (e) {}
}

function backToContent() {
    try { L().Controller.toggle('content'); } catch (e) {}
}

// ---------------------------------------------------------------- оформление

function addStyle() {
    if (document.getElementById('lw-style')) return;

    var css = [
        '.lw-watch-btn svg{width:1.6em;height:1.6em}',
        '.lw-box{padding:.4em .2em 0}',
        '.lw-kicker{font-size:.85em;letter-spacing:.08em;text-transform:uppercase;opacity:.55;margin-bottom:.5em}',
        '.lw-title{font-size:1.35em;font-weight:600;line-height:1.3;margin-bottom:.7em;word-break:break-word}',
        '.lw-row{display:flex;justify-content:space-between;align-items:center;padding:.8em 1.1em;margin-bottom:.35em;border-radius:.6em;background:rgba(255,255,255,.07);font-size:1.1em}',
        '.lw-row.focus{background:#fff;color:#000}',
        '.lw-row__val{font-weight:600;margin-left:1.2em;text-align:right}',
        '.lw-badges{margin-bottom:.6em}',
        '.lw-badge{display:inline-block;padding:.25em .65em;margin:0 .4em .4em 0;border-radius:.4em;background:rgba(255,255,255,.13);font-size:.95em}',
        '.lw-badge--hot{background:#2f6fe4}',
        '.lw-line{opacity:.75;margin-bottom:.8em}',
        '.lw-verdict{padding:.7em 1em;border-radius:.6em;margin-bottom:.8em;font-size:1.05em;border-left:.3em solid}',
        '.lw-verdict b{display:block;margin-bottom:.2em;font-size:1.1em}',
        '.lw-verdict--smooth{background:rgba(111,207,151,.14);border-color:#6fcf97}',
        '.lw-verdict--edge{background:rgba(242,201,76,.14);border-color:#f2c94c}',
        '.lw-verdict--lag{background:rgba(242,153,74,.16);border-color:#f2994a}',
        '.lw-verdict--bad{background:rgba(235,87,87,.16);border-color:#eb5757}',
        '.lw-check{margin:.15em 0}',
        '.lw-check::before{display:inline-block;width:1.4em;font-weight:700}',
        '.lw-check--ok::before{content:"✓";color:#6fcf97}',
        '.lw-check--miss::before{content:"✕";color:#eb5757}',
        '.lw-check--better::before{content:"↑";color:#f2c94c}',
        '.lw-note{margin:.7em 0;padding:.6em .9em;border-radius:.5em;background:rgba(255,255,255,.07)}',
        '.lw-tips{margin:.6em 0 0;padding-left:1.2em}',
        '.lw-tips li{margin:.4em 0;line-height:1.35}',
        '.lw-stats{opacity:.6;font-size:.9em;margin-top:.8em;line-height:1.5}',
        '.lw-reserve{padding:.7em 1em;border-radius:.6em;margin-bottom:.8em;border-left:.3em solid #f2994a;background:rgba(242,153,74,.16)}',
        '.lw-reserve b{display:block;margin-bottom:.2em;font-size:1.1em}',
        '.lw-big{font-size:5em;font-weight:200;line-height:1;margin:.05em 0 .15em}',
        '.lw-big small{font-size:.4em;margin-left:.1em;opacity:.6}',
        '.lw-cards--three .lw-card{flex:1 1 0;min-width:0}',
        '.lw-bar{height:.5em;border-radius:.25em;background:rgba(255,255,255,.12);overflow:hidden;margin:.9em 0}',
        '.lw-bar i{display:block;height:100%;width:0;background:#2f6fe4;transition:width .4s}',
        '.lw-live{font-size:1.1em;line-height:1.6}',
        '.lw-cards{display:flex;flex-wrap:wrap;margin:.2em -.3em .5em}',
        '.lw-card{flex:1 1 9em;margin:.3em;padding:.6em .9em;border-radius:.6em;background:rgba(255,255,255,.07)}',
        '.lw-card b{display:block;font-size:1.7em;line-height:1.15;font-weight:600}',
        '.lw-card span{opacity:.6;font-size:.85em}',
        '.lw-qrow{display:flex;align-items:center;margin:.25em 0;font-size:.95em}',
        '.lw-qrow__name{width:4.6em;opacity:.75}',
        '.lw-qrow__bar{flex:1;height:.55em;border-radius:.3em;background:rgba(255,255,255,.1);overflow:hidden;margin:0 .8em}',
        '.lw-qrow__bar i{display:block;height:100%;background:#2f6fe4}',
        '.lw-qrow__n{width:2.4em;text-align:right;opacity:.75}',
        '.lw-chips{margin:.5em 0 0;opacity:.85}',
        '.lw-tools{display:flex;flex-wrap:wrap;margin:.6em -.25em .5em}',
        '.lw-tool{margin:.25em;padding:.55em 1em;border-radius:.6em;background:rgba(255,255,255,.1)}',
        '.lw-tool b{font-weight:600}',
        '.lw-tool.focus{background:#fff;color:#000}',
        '.lw-item{display:flex;align-items:center;padding:.7em 1em;margin-bottom:.35em;border-radius:.6em;background:rgba(255,255,255,.07)}',
        '.lw-item.focus,.lw-more.focus{background:#fff;color:#000}',
        '.lw-item__main{flex:1;min-width:0}',
        '.lw-item__title{font-size:1.05em;line-height:1.3;word-break:break-word;margin-bottom:.4em}',
        '.lw-item__side{margin-left:1.1em;text-align:right;white-space:nowrap;line-height:1.35}',
        '.lw-item__side b{font-size:1.1em}',
        '.lw-item__meta{opacity:.65;font-size:.85em}',
        '.lw-item .lw-badge{margin-bottom:0;font-size:.85em}',
        '.lw-item.focus .lw-badge{background:rgba(0,0,0,.12)}',
        '.lw-item.focus .lw-badge--hot{background:#2f6fe4;color:#fff}',
        '.lw-dot{flex:none;width:.8em;height:.8em;margin-left:1em;border-radius:50%}',
        '.lw-dot--smooth{background:#6fcf97}',
        '.lw-dot--edge{background:#f2c94c}',
        '.lw-dot--lag{background:#f2994a}',
        '.lw-dot--bad{background:#eb5757}',
        '.lw-more{padding:.8em 1em;margin-bottom:.35em;border-radius:.6em;background:rgba(255,255,255,.07);text-align:center}',
        '.lw-empty{padding:1.2em .4em;opacity:.7}',
        '.lw-legend{margin-top:.8em;opacity:.5;font-size:.85em;line-height:1.4}',
        // окно ввода Лампы по умолчанию лежит ниже окон (слой 21 против 50), и клавиатуры из «Уточнить поиск» было бы не видно
        '.settings-input{z-index:60}'
    ].join('\n');

    var el = document.createElement('style');

    el.id = 'lw-style';
    el.appendChild(document.createTextNode(css));
    document.head.appendChild(el);
}

function h(tag, cls, text) {
    var el = $('<' + tag + '></' + tag + '>');

    if (cls) el.addClass(cls);
    if (text !== undefined) el.text(text);

    return el;
}

function openModal(params) {
    params.mask = true;
    params.size = params.size || 'medium';

    L().Modal.open(params);
}

// ---------------------------------------------------------------- описание раздачи

function badgesOf(entry) {
    var i = entry.info;
    var out = [];

    out.push({ t: S.QUALITY_LABEL[i.quality], hot: i.quality === 2160 });

    if (i.dv) out.push({ t: 'Dolby Vision', hot: true });
    if (i.hdr) out.push({ t: 'HDR', hot: true });
    if (i.codec) out.push({ t: i.codec.toUpperCase() });

    if (i.source) out.push({ t: { remux: 'Remux', bluray: 'BluRay', webdl: 'WEB-DL', webrip: 'WEBRip', hdtv: 'HDTV', hdrip: 'HDRip' }[i.source] });

    if (i.dub) out.push({ t: 'Дубляж' });
    else if (i.mvo) out.push({ t: 'Многоголосая' });

    i.langs.forEach(function (c) { out.push({ t: (LANG_NAME[c] || c) }); });

    if (i.subs) out.push({ t: 'Субтитры' });
    if (i.atmos) out.push({ t: 'Atmos / TrueHD' });

    return out;
}

function briefOf(entry) {
    var b = badgesOf(entry).slice(0, 3).map(function (x) { return x.t; });

    return b.join(' · ') + ' · ' + (S.formatSize(entry.item.Size) || '?') + ' · ↑' + entry.seeds;
}

function forecastBlock(entry) {
    var f = entry.forecast;
    var v = VERDICT[f.level] || VERDICT.unknown;
    var box = h('div', 'lw-verdict lw-verdict--' + v.cls);

    box.append(h('b', '', v.mark + ' Прикидка: ' + v.head.toLowerCase()));
    box.append(h('div', '', 'Фильму нужно около ' + entry.need + ' Мбит/с, раздача по числу раздающих даст порядка ' + entry.est + '. Точнее покажет замер при запуске.'));

    return box;
}

// Тяжёлая раздача: прикидка говорит, что скорости не хватит, но запас перед стартом это решает
function reserveFor(entry, movie) {
    var r = SP.reserve(entry.est, entry.need, SP.runtimeMin(movie));

    return r.needed && r.feasible ? r : null;
}

function reserveBlock(r) {
    var box = h('div', 'lw-reserve');

    box.append(h('b', '', TXT.reserveNeed));
    box.append(h('div', '', 'Без запаса будет лагать. Если накопить около ' + S.formatSize(r.bytes) + ' (≈ ' + r.waitMin + ' мин), досмотрите до конца без пауз.'));

    return box;
}

function checksBlock(entry, picked) {
    var box = h('div', 'lw-checks');
    var shown = 0;

    entry.checks.forEach(function (c) {
        if (!CHECK_NAME[c.key] || !c.wanted) return;

        var text = CHECK_NAME[c.key](c);
        var cls = c.ok ? 'ok' : c.better ? 'better' : 'miss';

        if (!c.ok && c.got && c.key === 'quality') text += (c.better ? ' (есть ' + c.got + ', выше)' : ' (нашлось ' + c.got + ')');
        else if (!c.ok && c.key !== 'quality') text += ' (нет)';

        box.append(h('div', 'lw-check lw-check--' + cls, text));
        shown++;
    });

    return shown ? box : $();
}

function statsLine(stats) {
    var q = Object.keys(stats.quality).map(function (k) { return k + ': ' + stats.quality[k]; }).join(' · ');
    var tr = Object.keys(stats.tracker).sort(function (a, b) { return stats.tracker[b] - stats.tracker[a]; }).slice(0, 4).map(function (k) { return k + ' ' + stats.tracker[k]; }).join(' · ');

    return 'Найдено ' + stats.total + ', подходит ' + stats.usable + (q ? '. ' + q : '') + (tr ? '. Трекеры: ' + tr : '');
}

function missedText(picked) {
    var names = picked.missed.map(function (c) {
        var t = CHECK_NAME[c.key] ? CHECK_NAME[c.key](c) : c.key;

        return t.charAt(0).toLowerCase() + t.slice(1);
    });

    if (!names.length) return '';

    return 'Не нашлось: ' + names.join(', ') + '. Взято лучшее из оставшегося.';
}

// ---------------------------------------------------------------- кнопка на карточке

function addButton(e) {
    if (!e || e.type !== 'complite' || !e.data || !e.data.movie) return;
    if (window.lampa_settings && window.lampa_settings.torrents_use === false) return;

    var movie = e.data.movie;
    var root = e.object.activity.render();

    if (root.find('.lw-watch-btn').length) return;

    var btn = $('<div class="full-start__button selector lw-watch-btn"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2 4 14h6l-1 8 9-12h-6z"/></svg><span></span></div>');

    btn.find('span').text(TXT.button);
    btn.on('hover:enter', function () { openWishes(movie); });

    var holder = root.find('.full-start-new__buttons');

    if (!holder.length) holder = root.find('.full-start__buttons');

    if (holder.length) {
        var play = holder.find('.button--play');

        if (play.length) play.after(btn);
        else holder.prepend(btn);
    } else {
        root.find('.view--torrent').after(btn);
    }

    root.data('lw-movie', movie);
    paintNext(root, movie);
    prefetchLater(root, movie);
}

// ---------------------------------------------------------------- сериал: следующая серия

// Что предложить для сериала: запись о раздаче, процент просмотра и следующий шаг
function nextFor(movie) {
    if (!LW.series || !SP.isTv(movie)) return null;

    var rec = LW.series.get(movie);

    if (!rec) return null;

    var seasons = seasonList(movie);
    var percent = LW.series.watchedPercent(movie, rec.season, rec.episode);
    var eps = 0;

    seasons.forEach(function (x) { if (x.n === rec.season) eps = x.episodes; });

    var st = LW.series.step(rec, percent, eps) || LW.series.nextSeason(rec, percent, seasons, new Date().getTime());

    if (!st) return null;

    st.search = !st.resume && !LW.series.covers(rec, st);

    return { rec: rec, step: st };
}

// Кнопка «Серия N · та же раздача» перед «Лучшая раздача»; саму её тогда зовём «Другая раздача»
function paintNext(root, movie) {
    var watch = root.find('.lw-watch-btn');
    var next = root.find('.lw-next-btn');
    var n = nextFor(movie);

    if (!watch.length) return;

    if (!n) {
        next.remove();
        watch.find('span').text(TXT.button);
        return;
    }

    if (!next.length) {
        next = $('<div class="full-start__button selector lw-next-btn"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg><span></span></div>');
        next.on('hover:enter', function () { playNext(movie); });
        watch.before(next);
    }

    next.find('span').text(LW.series.label(n.step));
    watch.find('span').text(TXT.otherRelease);
}

function playNext(movie) {
    var n = nextFor(movie);

    if (!n) return openWishes(movie);

    var w = loadWishes();

    w.season = n.step.season;
    w.episode = n.step.episode;

    // в прежней раздаче этой серии нет: ищем раздачу с ней
    if (n.step.search) return findAndWatch(movie, w);

    var entry = S.evaluate(safeItem(n.rec.item), w, movie);
    var picked = { wishes: w, best: entry, ranked: [entry], playable: [entry], missed: [], stats: { total: 1, usable: 1, quality: {}, tracker: {} } };

    noty('Серия ' + w.episode + ' · ' + briefOf(entry));
    launch(movie, picked, entry, 'next');
}

// Вернулись с просмотра на карточку: надписи на кнопках могли устареть
function refreshNext() {
    try {
        var root = $('.activity--active');
        var movie = root.data('lw-movie');

        if (movie) paintNext(root, movie);
    } catch (e) {}
}

// ---------------------------------------------------------------- пожелания

function openWishes(movie) {
    var w = loadWishes();
    var tv = SP.isTv(movie);
    var seasons = tv ? seasonList(movie) : [];
    var box = h('div', 'lw-box lw-box--wishes');
    var rows = {};

    if (tv && seasons.length) w.season = seasons[0].n;

    function valueText(key) {
        if (key === 'season') return w.season ? 'Сезон ' + w.season : 'Не важно';
        if (key === 'episode') return w.episode ? 'Серия ' + w.episode : 'Выбрать в списке';

        return optionLabel(key, w[key]);
    }

    function refresh(key) {
        rows[key].find('.lw-row__val').text(valueText(key));
    }

    // другой сезон: выбранная серия от старого сезона уже не годится
    function changed(key) {
        refresh(key);

        if (key === 'season' && rows.episode) {
            w.episode = 0;
            refresh('episode');
        }
    }

    function chooseFrom(key, list) {
        // list: [[значение, подпись], ...]; короткие списки листаем по кругу, длинные открываем меню
        if (list.length <= 5) {
            var idx = 0;
            var i;

            for (i = 0; i < list.length; i++) {
                if (list[i][0] === w[key]) idx = i;
            }

            w[key] = list[(idx + 1) % list.length][0];
            changed(key);

            return;
        }

        L().Select.show({
            title: ROW_LABEL[key],
            items: list.map(function (o) { return { title: o[1], value: o[0], selected: o[0] === w[key] }; }),
            onSelect: function (a) {
                w[key] = a.value;
                changed(key);
                L().Controller.toggle('modal');
            },
            onBack: function () { L().Controller.toggle('modal'); }
        });
    }

    function addRow(key) {
        var row = $('<div class="lw-row selector"><div class="lw-row__name"></div><div class="lw-row__val"></div></div>');

        row.find('.lw-row__name').text(ROW_LABEL[key]);
        rows[key] = row;
        refresh(key);

        row.on('hover:enter', function () {
            if (key === 'season') {
                chooseFrom(key, seasons.map(function (s) { return [s.n, 'Сезон ' + s.n]; }).concat([[0, 'Не важно']]));
            } else if (key === 'episode') {
                var cur = seasons.filter(function (s) { return s.n === w.season; })[0];
                var count = (cur && cur.episodes) || 24;
                var list = [[0, 'Выбрать в списке']];
                var n;

                for (n = 1; n <= count; n++) list.push([n, 'Серия ' + n]);

                chooseFrom(key, list);
            } else {
                chooseFrom(key, OPTIONS[key]);
            }
        });

        box.append(row);
    }

    ['source', 'quality', 'hdr', 'dv', 'lang', 'voice', 'subs', 'seeds'].forEach(addRow);

    if (tv && seasons.length) {
        addRow('season');
        addRow('episode');
    }

    addRow('instant');

    openModal({
        title: TXT.wishesTitle,
        html: box,
        buttons: [
            { name: TXT.go, onSelect: function () { closeModal(); findAndWatch(movie, w); } },
            { name: TXT.showList, onSelect: function () { closeModal(); findAndWatch(movie, w, 'list'); } }
        ],
        onBack: function () { closeModal(); backToContent(); }
    });
}

// ---------------------------------------------------------------- поиск

// mode: 'best' (по умолчанию) показывает лучшую раздачу, 'list' открывает весь список. query: свой поисковый запрос.
// repaired: парсер в этом поиске уже подбирали заново, второй раз не пытаемся.
function findAndWatch(movie, w, mode, query, repaired) {
    var my = ++runId;
    var started = new Date().getTime();

    saveWishes(w);

    // Общая часть: у нас есть ответ парсера (свой или найденный заранее), выбираем лучшую раздачу.
    function onResults(json, ahead) {
        if (my !== runId) return;

        var picked = S.pick(((json && json.Results) || []).map(safeItem), w, movie);

        picked.seconds = ahead ? 0 : Math.round((new Date().getTime() - started) / 1000);
        picked.ahead = !!ahead;
        picked.query = query || '';

        if (!ahead) closeModal();

        if (mode === 'list' && picked.ranked.length) return openList(movie, picked);

        if (!picked.best) return showNothing(movie, w, '', mode, picked);

        if (w.instant) {
            noty('Выбрано: ' + briefOf(picked.best));
            return launch(movie, picked, picked.best);
        }

        showResult(movie, picked, picked.best);
    }

    // Раздачи уже найдены заранее: экран поиска не нужен. После подбора парсера (repaired) старому ответу не верим.
    var ahead = repaired ? null : cachedAll(movie, w, query);

    if (ahead) return onResults(ahead, true);

    var box = h('div', 'lw-box');

    box.append(h('div', 'lw-title', TXT.searching));
    box.append(h('div', 'lw-line', TXT.searchingSub));
    box.append($('<div class="lw-bar"><i style="width:60%"></i></div>'));

    openModal({
        title: '',
        html: box,
        size: 'small',
        onBack: function () {
            runId++;

            // Parser.clear отменяет запросы молча, без ответа и без ошибки: ждать их больше нельзя
            try { L().Parser.clear(); } catch (e) {}

            inflight = {};

            closeModal();
            backToContent();
        }
    });

    // noRepair: молчит Pirate Bay, парсер тут ни при чём
    function fail(text, noRepair) {
        if (my !== runId) return;

        closeModal();

        if (noRepair) return showNothing(movie, w, text, mode, null);

        if (LW.health) LW.health.note('parser', text);

        // парсер молчит: подбираем другой сами и повторяем поиск; не вышло или выключено — даём кнопку
        var again = function () { findAndWatch(movie, w, mode, query, true); };

        if (!repaired && LW.setup && LW.setup.autoOn()) {
            LW.setup.repairParser(function (status) {
                if (my !== runId) return;

                if (status === 'applied') {
                    if (LW.health) LW.health.note('parser', text, 'Плагин сам подобрал другой парсер и повторил поиск');

                    return again();
                }

                if (status === 'cancel') return backToContent();

                showNothing(movie, w, text, mode, null, again);
            });

            return;
        }

        showNothing(movie, w, text, mode, null, LW.setup ? again : null);
    }

    getAll(movie, w, query, !!repaired, function (json) { onResults(json, false); }, function (err, tpbOnly) {
        if (tpbOnly) return fail(TXT.tpbError, true);

        fail(TXT.parserError + (err ? ': ' + shortText(err, 120) : ''));
    });
}

// ---------------------------------------------------------------- источники: парсер Лампы и The Pirate Bay

// свой поисковый запрос идёт только в парсер: Pirate Bay ищет по карточке, а не по тексту
function sourceFor(w, query) {
    if (query || !LW.tpb) return 'local';

    return w.source || 'all';
}

function cachedAll(movie, w, query) {
    var src = sourceFor(w, query);
    var local = src === 'tpb' ? { Results: [] } : cachedResults(movie, w.season, query);
    var tpb = src === 'local' ? [] : LW.tpb.cached(movie, w.season, w.episode);

    if (!local || !tpb) return null;

    return { Results: (local.Results || []).concat(tpb) };
}

// Оба источника спрашиваем одновременно. Ошибка только если не из чего выбирать.
// Если парсер уже нашёл подходящее, а Pirate Bay молчит, ждём его недолго: ответ всё равно ляжет в кеш.
function getAll(movie, w, query, fresh, ok, fail) {
    var src = sourceFor(w, query);

    if (src === 'local') return getResults(movie, w.season, query, fresh, ok, fail);

    if (src === 'tpb') {
        return LW.tpb.find(movie, w.season, w.episode, function (items, failed) {
            if (failed && !items.length) fail('', true);
            else ok({ Results: items });
        });
    }

    var ready = fresh ? null : cachedResults(movie, w.season, query);
    var local = ready ? { value: ready } : null;
    var tpb = null;
    var over = false;
    var grace = null;

    function end() {
        if (over || !local) return;

        if (!tpb) {
            if (!grace && !local.failed && S.pick((local.value && local.value.Results) || [], w, movie).best) grace = setTimeout(function () { tpb = []; end(); }, TPB_GRACE_MS);

            return;
        }

        over = true;
        clearTimeout(grace);

        if (local.failed && !tpb.length) return fail(local.value);
        if (local.failed) noty(TXT.parserSilent);

        ok({ Results: ((!local.failed && local.value && local.value.Results) || []).concat(tpb) });
    }

    LW.tpb.find(movie, w.season, w.episode, function (items) {
        if (over) return;

        tpb = items;
        end();
    });

    if (ready) return end();

    getResults(movie, w.season, query, fresh, function (json) { local = { value: json }; end(); }, function (err) { local = { failed: true, value: err }; end(); });
}

// ---------------------------------------------------------------- поиск заранее

function prefetchOn() {
    var v;

    try { v = L().Storage.get(STORE_PREFETCH, true); } catch (e) { return true; }

    return !(v === false || v === 'false');
}

function resultsKey(movie, season, query) {
    return (movie && movie.id ? movie.id : '') + '|' + (season || 0) + '|' + (query || '');
}

function cachedResults(movie, season, query) {
    var hit = found[resultsKey(movie, season, query)];

    return hit && new Date().getTime() - hit.at < PREFETCH_TTL ? hit.json : null;
}

// Один запрос на ключ. Если такой поиск уже идёт (например, начатый заранее), присоединяемся к нему, а не гоняем парсер ещё раз.
// fresh: игнорировать идущий поиск (после подбора парсера).
function getResults(movie, season, query, fresh, ok, fail) {
    var key = resultsKey(movie, season, query);

    var cur = inflight[key];

    if (!fresh && cur && new Date().getTime() - cur.at < JOIN_MS) {
        cur.push({ ok: ok, fail: fail });
        return;
    }

    // кто ждал прежний запрос, получит ответ нового
    runSearch(key, movie, season, query, (cur || []).concat([{ ok: ok, fail: fail }]));
}

function runSearch(key, movie, season, query, waiters) {
    var guard = setTimeout(function () { end(true, ''); }, PARSER_GUARD_MS);

    waiters.at = new Date().getTime();
    inflight[key] = waiters;

    function end(failed, value) {
        clearTimeout(guard);

        // поиск отменили или начали заново: этот ответ уже не наш
        if (inflight[key] !== waiters) return;

        var list = waiters;
        var t = new Date().getTime();

        delete inflight[key];

        // пустой ответ не запоминаем: парсер мог просто моргнуть
        if (!failed && value && value.Results && value.Results.length) {
            Object.keys(found).forEach(function (k) { if (t - found[k].at >= PREFETCH_TTL) delete found[k]; });
            found[key] = { at: t, json: value };
        }

        list.forEach(function (x) { if (failed) x.fail(value); else x.ok(value); });
    }

    try {
        L().Parser.get(searchObject(movie, season, query), function (json) { end(false, json); }, function (err) { end(true, err); });
    } catch (e) {
        log('Parser.get: ' + e);
        end(true, '');
    }
}

function searching() {
    var t = new Date().getTime();

    return Object.keys(inflight).some(function (k) { return t - inflight[k].at < JOIN_MS; });
}

// Parser.clear зовёт и сама Лампа, например при выходе из своего списка торрентов. Отменённые поиски помечаем:
// следующий начнёт запрос заново, а не будет ждать ответа, который не придёт.
function watchParserClear() {
    var P = L().Parser;

    if (!P || !P.clear || P.clear.lw) return;

    var orig = P.clear;

    P.clear = function () {
        Object.keys(inflight).forEach(function (k) { inflight[k].at = 0; });

        return orig.apply(this, arguments);
    };

    P.clear.lw = true;
}

// Когда карточка открыта, парсер уже можно спросить: к нажатию «Лучшая раздача» ответ будет готов
function prefetchLater(root, movie) {
    if (!prefetchOn() || !L().Parser) return;

    setTimeout(function () {
        if (!prefetchOn() || searching()) return;

        var seasons = SP.isTv(movie) ? seasonList(movie) : [];
        var season = seasons.length ? seasons[0].n : 0;

        var src = loadWishes().source;

        if (LW.tpb && src !== 'local') LW.tpb.find(movie, season, 0, function () {});

        if (src === 'tpb' || cachedResults(movie, season, '')) return;

        runSearch(resultsKey(movie, season, ''), movie, season, '', []);
    }, PREFETCH_DELAY);
}

// retry: если задан, парсер не ответил, и первой кнопкой идёт «Подобрать парсер»
function showNothing(movie, w, text, mode, picked, retry) {
    var box = h('div', 'lw-box');
    var buttons = [{ name: TXT.changeWishes, onSelect: function () { closeModal(); openWishes(movie); } }];

    if (retry) {
        buttons.unshift({ name: TXT.fixParser, onSelect: function () {
            closeModal();

            LW.setup.openParserSetup({ onDone: function (status) {
                if (status === 'applied') retry();
                else if (status === 'cancel' || status === 'none') backToContent();
                else showNothing(movie, w, text, mode, picked, retry);
            } });
        } });
    }

    box.append(h('div', 'lw-title', text || TXT.nothing));
    box.append(h('div', 'lw-line', retry ? TXT.parserSub : TXT.nothingSub));

    buttons.push({ name: TXT.refine, onSelect: function () { refineSearch(movie, picked, w, mode); } });

    // что-то нашлось, но всё отсеяно как мусор: даём посмотреть всё как есть
    if (picked && picked.ranked.length) {
        buttons.push({ name: TXT.showList + ' (' + picked.ranked.length + ')', onSelect: function () {
            picked.view = newView();
            picked.view.junk = true;
            closeModal();
            openList(movie, picked);
        } });
    }

    buttons.push({ name: TXT.standardList, onSelect: function () { openStandardList(movie, w.season); } });

    openModal({ title: '', html: box, buttons: buttons, onBack: function () { closeModal(); backToContent(); } });
}

// ---------------------------------------------------------------- результат

function showResult(movie, picked, entry) {
    var box = h('div', 'lw-box');
    var badges = h('div', 'lw-badges');

    box.append(h('div', 'lw-kicker', entry === picked.best ? TXT.best : TXT.chosen));
    box.append(h('div', 'lw-title', shortText(entry.item.Title, 140)));

    badgesOf(entry).forEach(function (b) { badges.append(h('span', 'lw-badge' + (b.hot ? ' lw-badge--hot' : ''), b.t)); });
    box.append(badges);

    box.append(h('div', 'lw-line', (S.formatSize(entry.item.Size) || '?') + ' · раздающих ' + entry.seeds + ' · ' + (entry.item.Tracker || '?')));
    var heavy = reserveFor(entry, movie);

    box.append(forecastBlock(entry));

    if (heavy) box.append(reserveBlock(heavy));

    box.append(checksBlock(entry, picked));

    var miss = entry === picked.best ? missedText(picked) : '';

    if (miss) box.append(h('div', 'lw-note', miss));

    box.append(h('div', 'lw-stats', statsLine(picked.stats) + '. ' + (picked.ahead ? TXT.foundAhead : 'Поиск занял ' + (picked.seconds || 0) + ' с') + '.'));

    var buttons = [];

    if (heavy) {
        var easy = SP.lighter(picked.ranked, entry.est, entry);

        buttons.push({ name: TXT.reserveGo, onSelect: function () { closeModal(); launch(movie, picked, entry, 'reserve'); } });
        buttons.push({ name: TXT.now, onSelect: function () { closeModal(); launch(movie, picked, entry, 'now'); } });

        if (easy) buttons.push({ name: TXT.lighterShort, onSelect: function () { showResult(movie, picked, easy); } });
    } else {
        buttons.push({ name: TXT.launch, onSelect: function () { closeModal(); launch(movie, picked, entry); } });
    }

    if (picked.playable.length > 1) buttons.push({ name: TXT.others, onSelect: function () { showOthers(movie, picked, entry); } });

    buttons.push({ name: TXT.changeWishes, onSelect: function () { closeModal(); openWishes(movie); } });
    buttons.push({ name: TXT.showList, onSelect: function () { closeModal(); openList(movie, picked); } });

    openModal({ title: '', html: box, buttons: buttons, onBack: function () {
        closeModal();

        // пришли из списка: Назад возвращает в него, на то же место
        if (picked.listOpen) openList(movie, picked);
        else backToContent();
    } });
}

function showOthers(movie, picked, current) {
    var items = picked.playable.filter(function (e) { return e !== current; }).slice(0, 10).map(function (e) {
        var v = VERDICT[e.forecast.level] || VERDICT.unknown;

        return { title: shortText(e.item.Title, 90), subtitle: briefOf(e) + ' · ' + v.head.toLowerCase(), entry: e };
    });

    L().Select.show({
        title: TXT.others,
        items: items,
        onSelect: function (a) { closeModal(); showResult(movie, picked, a.entry); },
        onBack: function () { L().Controller.toggle('modal'); }
    });
}

// ---------------------------------------------------------------- список раздач

function loadSort() {
    var v = '';

    try { v = L().Storage.get(STORE_SORT, '') || ''; } catch (e) {}

    return LL.SORTS.some(function (x) { return x[0] === v; }) ? v : 'best';
}

function saveSort(v) {
    try { L().Storage.set(STORE_SORT, v); } catch (e) {}
}

// Состояние списка живёт в самом результате поиска: после просмотра раздачи список открывается там же, где был
function newView() {
    return { sort: loadSort(), filters: {}, junk: false, limit: PAGE, focus: null };
}

function gbText(n) {
    return (n >= 10 ? n.toFixed(0) : n.toFixed(1)).replace('.', ',');
}

function statCard(value, label) {
    var card = h('div', 'lw-card');

    card.append(h('b', '', String(value)));
    card.append(h('span', '', label));

    return card;
}

function listStats(shown, base, total) {
    var s = LL.summary(shown);
    var box = h('div', 'lw-statblock');
    var cards = h('div', 'lw-cards');

    cards.append(statCard(shown.length, 'показано из ' + base.length));
    cards.append(statCard(s.smooth, 'потянут по прикидке'));
    cards.append(statCard(s.maxSeeds, 'раздающих максимум, медиана ' + s.medianSeeds));
    cards.append(statCard(s.maxGb ? gbText(s.minGb) + '–' + gbText(s.maxGb) : '—', 'ГБ, разброс размеров'));
    box.append(cards);

    var top = 0;

    s.quality.forEach(function (q) { if (q.count > top) top = q.count; });

    s.quality.forEach(function (q) {
        var row = h('div', 'lw-qrow');
        var bar = h('div', 'lw-qrow__bar');

        bar.append($('<i></i>').css('width', Math.max(4, Math.round(q.count / top * 100)) + '%'));

        row.append(h('div', 'lw-qrow__name', LL.valueLabel('quality', q.value)));
        row.append(bar);
        row.append(h('div', 'lw-qrow__n', String(q.count)));
        box.append(row);
    });

    var chips = [];

    if (s.hdr) chips.push('HDR ' + s.hdr);
    if (s.dv) chips.push('Dolby Vision ' + s.dv);
    if (s.dub) chips.push('Дубляж ' + s.dub);
    if (s.mvo) chips.push('Многоголосая ' + s.mvo);
    if (s.subs) chips.push('Субтитры ' + s.subs);
    if (s.viewed) chips.push(TXT.viewed + ' ' + s.viewed);

    s.trackers.slice(0, 4).forEach(function (t) { chips.push(t.value + ' ' + t.count); });

    if (total > base.length) chips.push('скрыто как мусор ' + (total - base.length));

    if (chips.length) box.append(h('div', 'lw-chips', chips.join(' · ')));

    return box;
}

function listRow(movie, picked, entry, index) {
    var row = h('div', 'lw-item selector');
    var main = h('div', 'lw-item__main');
    var side = h('div', 'lw-item__side');
    var badges = h('div', 'lw-item__badges');
    var v = VERDICT[entry.forecast.level] || VERDICT.unknown;
    var date = LL.dateLabel(entry);

    main.append(h('div', 'lw-item__title', shortText(entry.item.Title, 110)));

    if (entry === picked.best) badges.append(h('span', 'lw-badge lw-badge--hot', TXT.bestMark));

    badgesOf(entry).slice(0, 7).forEach(function (b) { badges.append(h('span', 'lw-badge' + (b.hot ? ' lw-badge--hot' : ''), b.t)); });

    if (entry.item.viewed) badges.append(h('span', 'lw-badge', TXT.viewed));

    main.append(badges);

    side.append(h('b', '', S.formatSize(entry.item.Size) || '?'));
    side.append(h('div', '', '↑' + entry.seeds));
    side.append(h('div', 'lw-item__meta', (entry.item.Tracker || '?') + (date ? ' · ' + date : '')));

    row.append(main);
    row.append(side);
    row.append(h('div', 'lw-dot lw-dot--' + v.cls).attr('title', v.head));

    row.on('hover:enter', function () {
        picked.view.focus = { type: 'row', index: index };
        listModal = null;

        closeModal();
        showResult(movie, picked, entry);
    });

    return row;
}

function listTool(label, value, onEnter) {
    var el = h('div', 'lw-tool selector');

    el.append(document.createTextNode(label));

    if (value) el.append(h('b', '', value));

    el.on('hover:enter', onEnter);

    return el;
}

function buildList(movie, picked) {
    var view = picked.view;
    var base = LL.visible(picked.ranked, view.junk);
    var shown = LL.sort(LL.filter(base, view.filters), view.sort);
    var root = h('div', 'lw-box lw-list');
    var tools = h('div', 'lw-tools');
    var rows = [];
    var sortBtn;
    var filterBtn;
    var active = LL.activeCount(view.filters);
    var focus = null;

    root.append(h('div', 'lw-kicker', TXT.listKicker + (picked.query ? ' · «' + shortText(picked.query, 40) + '»' : '')));
    root.append(h('div', 'lw-title', shortText(movie.title || movie.name || '', 90)));
    root.append(listStats(shown, base, picked.ranked.length));

    sortBtn = listTool(TXT.sortLabel + ': ', LL.sortName(view.sort), function () { pickSort(movie, picked); });
    filterBtn = listTool(TXT.filters, active ? ' · ' + active : '', function () { pickFilters(movie, picked); });

    tools.append(sortBtn);
    tools.append(filterBtn);
    tools.append(listTool(TXT.refine, '', function () { refineSearch(movie, picked, picked.wishes, 'list'); }));
    tools.append(listTool(TXT.standardList, '', function () { listModal = null; picked.listOpen = false; openStandardList(movie, picked.wishes.season); }));
    root.append(tools);

    shown.slice(0, view.limit).forEach(function (entry, i) {
        var row = listRow(movie, picked, entry, i);

        rows.push(row);
        root.append(row);
    });

    if (shown.length > view.limit) {
        var more = h('div', 'lw-more selector', TXT.more + ' (' + (shown.length - view.limit) + ')');

        more.on('hover:enter', function () {
            view.focus = { type: 'row', index: view.limit };
            view.limit += PAGE;
            redrawList(movie, picked);
        });

        root.append(more);
    }

    if (!shown.length) root.append(h('div', 'lw-empty', shown.length === 0 && !base.length ? TXT.emptyJunk : TXT.emptyFilters));

    if (shown.length) root.append(h('div', 'lw-legend', TXT.legend));

    var f = view.focus;

    if (f && f.type === 'tool') focus = f.name === 'filter' ? filterBtn : sortBtn;
    else if (f && f.type === 'row') focus = rows[f.index] || rows[rows.length - 1] || null;
    // по умолчанию фокус на первой кнопке: если сразу встать на раздачу, шапка со статистикой уедет за край

    return { root: root, focus: focus ? focus[0] : undefined };
}

// Фокус на панели кнопок: Лампа прокрутила бы окно к ней и спрятала шапку со статистикой, поэтому возвращаем наверх
function showListTop(view) {
    if (view.focus && view.focus.type === 'row') return;

    try { L().Modal.scroll().reset(); } catch (e) {}
}

function openList(movie, picked) {
    if (!picked.view) picked.view = newView();

    picked.listOpen = true;

    var built = buildList(movie, picked);
    var params = {
        title: '',
        html: built.root,
        size: 'large',
        scroll_to_center: true,
        select: built.focus,
        onBack: function () {
            listModal = null;
            picked.listOpen = false;

            closeModal();
            backToContent();
        }
    };

    listModal = params;
    openModal(params);
    showListTop(picked.view);
}

// Перерисовывает список в том же окне (Modal.update). В старой Лампе без него окно создаётся заново.
function redrawList(movie, picked) {
    var Modal = L().Modal;

    if (listModal && Modal && Modal.update) {
        try {
            var built = buildList(movie, picked);

            listModal.select = built.focus;
            Modal.update(built.root);
            showListTop(picked.view);

            return;
        } catch (e) {
            log('Modal.update: ' + e);
        }
    }

    listModal = null;
    closeModal();
    openList(movie, picked);
}

function pickSort(movie, picked) {
    var view = picked.view;

    L().Select.show({
        title: TXT.sortTitle,
        items: LL.SORTS.map(function (x) { return { title: x[1], key: x[0], selected: x[0] === view.sort }; }),
        onSelect: function (a) {
            view.sort = a.key;
            view.focus = { type: 'tool', name: 'sort' };
            saveSort(a.key);
            redrawList(movie, picked);
        },
        onBack: function () { L().Controller.toggle('modal'); }
    });
}

function pickFilters(movie, picked) {
    var view = picked.view;
    var facets = LL.facets(LL.visible(picked.ranked, view.junk));
    var items = [];

    LL.FILTERS.forEach(function (key) {
        var current = view.filters[key];

        // фильтр с одним вариантом ничего не отсеивает: не загромождаем меню
        if (facets[key].length < 2 && !current) return;

        items.push({ title: LL.KEY_LABEL[key], subtitle: current ? LL.valueLabel(key, current, LANG_NAME) : TXT.anyValue, key: key });
    });

    items.push({ title: TXT.junk, subtitle: view.junk ? TXT.junkShown : TXT.junkHidden, key: '_junk' });

    if (LL.activeCount(view.filters)) items.push({ title: TXT.resetFilters, key: '_reset' });

    L().Select.show({
        title: TXT.filtersTitle,
        items: items,
        onSelect: function (a) {
            view.focus = { type: 'tool', name: 'filter' };
            view.limit = PAGE;

            if (a.key === '_junk') {
                view.junk = !view.junk;
                redrawList(movie, picked);
            } else if (a.key === '_reset') {
                view.filters = {};
                redrawList(movie, picked);
            } else {
                pickFilterValue(movie, picked, a.key, facets[a.key]);
            }
        },
        onBack: function () { L().Controller.toggle('modal'); }
    });
}

function pickFilterValue(movie, picked, key, values) {
    var view = picked.view;
    var current = view.filters[key];
    var items = [{ title: TXT.anyValue, value: '', selected: !current }];

    values.forEach(function (v) {
        items.push({ title: LL.valueLabel(key, v.value, LANG_NAME) + ' · ' + v.count, value: v.value, selected: current === v.value });
    });

    L().Select.show({
        title: LL.KEY_LABEL[key],
        items: items,
        onSelect: function (a) {
            if (a.value) view.filters[key] = a.value;
            else delete view.filters[key];

            view.focus = { type: 'tool', name: 'filter' };
            redrawList(movie, picked);
        },
        onBack: function () { L().Controller.toggle('modal'); }
    });
}

// Свой поисковый запрос, как «Уточнить» в обычном списке Лампы
function refineSearch(movie, picked, w, mode) {
    var Input = L().Input;

    if (!Input || !Input.edit) {
        noty('В этой версии Лампы нет ввода текста');
        return;
    }

    var current = (picked && picked.query) || searchText(movie, w.season).search;

    Input.edit({ free: true, title: TXT.refineTitle, nosave: true, value: current }, function (value) {
        value = ((value || '') + '').replace(/^\s+|\s+$/g, '');

        if (!value) {
            try { L().Controller.toggle('modal'); } catch (e) {}
            return;
        }

        listModal = null;

        if (picked) picked.listOpen = false;

        closeModal();
        findAndWatch(movie, w, mode, value);
    });
}

// ---------------------------------------------------------------- запуск

// mode: 'reserve' — при нехватке скорости сразу копить запас; 'now' и 'next' — без замера скорости
function launch(movie, picked, entry, mode) {
    var Torrent = L().Torrent;

    if (!Torrent || !Torrent.start) {
        noty('В этой версии Лампы нет запуска торрентов');
        return;
    }

    var element = entry.item;

    element.poster = movie.img;

    if (LW.series && SP.isTv(movie) && picked.wishes && picked.wishes.episode > 0) LW.series.remember(movie, picked.wishes, element);

    pending = { time: new Date().getTime(), movie: movie, picked: picked, entry: entry, wishes: picked.wishes, target: null, started: false, mode: mode || '' };

    // фильм: сразу известно, какой файл главный. Сериал: ищем нужную серию, когда Лампа отрисует список.
    try {
        Torrent.start(element, movie);
    } catch (e) {
        log('Torrent.start: ' + e);
        pending = null;
    }
}

function chooseMainFile(items) {
    var best = null;

    (items || []).forEach(function (f) {
        if (!best || (f.length || 0) > (best.length || 0)) best = f;
    });

    return best;
}

function onTorrentFile(e) {
    if (!pending) return;

    if (new Date().getTime() - pending.time > PENDING_TTL) {
        pending = null;
        return;
    }

    if (e.type === 'list_open') {
        if (!SP.isTv(pending.movie)) pending.target = chooseMainFile(e.items);
        else if (pending.mode === 'next') missingLater(pending);
    } else if (e.type === 'render') {
        var want = pending.wishes.episode;
        var el = e.element;
        var hit;

        if (pending.started) return;

        if (SP.isTv(pending.movie)) {
            hit = want > 0 && el.episode === want && (!pending.wishes.season || !el.season || el.season === pending.wishes.season);
        } else {
            hit = el === pending.target;
        }

        if (hit) {
            pending.started = true;

            var p = pending;
            var item = e.item;

            // Лампа сначала достроит окно со списком, потом мы запускаем: иначе нажатие уйдёт в пустоту
            setTimeout(function () { check(p, el, item); }, SETTLE_MS);
        }
    } else if (e.type === 'list_close') {
        if (cancelMeasure) cancelMeasure();

        pending = null;
    }
}

// Серии раздачи Лампа рисует сразу после list_open. Если к этому времени нужная не нашлась, говорим об этом и забываем раздачу
function missingLater(p) {
    setTimeout(function () {
        if (pending !== p || p.started) return;

        noty(TXT.nextMissing + p.wishes.episode + '. Выберите «' + TXT.otherRelease + '»');

        if (LW.series) LW.series.forget(p.movie);
    }, MISSING_MS);
}

function measureUrl(url) {
    if (!url || url.indexOf('/stream/') < 0) return null; // транскодирование (gst) не мерим

    return url.replace(/&(?:preload|play)(?=$|&)/, '&preload');
}

function makeGet() {
    var Reguest = L().Reguest;

    if (!Reguest) return null;

    var net = new Reguest();

    net.timeout(3000);

    return {
        get: function (url, ok, fail) {
            net.silent(url, function (json) { ok(json && typeof json === 'object' ? json : {}); }, function () { fail(); });
        },
        clear: function () { try { net.clear(); } catch (e) {} }
    };
}

// Замеряем скорость и решаем, запускать ли сразу
function check(p, element, item) {
    pending = null;

    var url = measureUrl(element.url);
    var net = makeGet();

    if (p.mode === 'now' || p.mode === 'next') return play(item);
    if (!url || !net) return play(item);

    var box = h('div', 'lw-box');
    var live = h('div', 'lw-live', 'Подключаюсь…');
    var bar = $('<div class="lw-bar"><i></i></div>');
    var done = false;

    box.append(h('div', 'lw-line', TXT.checkingSub));
    box.append(bar);
    box.append(live);

    function stop() {
        done = true;

        if (cancelMeasure) cancelMeasure();

        cancelMeasure = null;
        net.clear();
    }

    openModal({
        title: TXT.checking,
        html: box,
        size: 'medium',
        buttons: [
            { name: TXT.skip, onSelect: function () { stop(); closeModal(); play(item); } }
        ],
        onBack: function () { stop(); closeModal(); }
    });

    cancelMeasure = SP.measure({ url: url, get: net.get, duration: MEASURE_MS, interval: TICK_MS, warmup: WARMUP_MS, enough: p.entry.need * 2 }, function (res) {
        if (done) return;

        done = true;
        cancelMeasure = null;
        net.clear();

        closeModal();

        if (res.reason === 'cancel') return;

        verdictFlow(p, element, item, res);
    }, function (s) {
        if (done) return;

        bar.find('i').css('width', Math.min(100, Math.round(s.elapsed / MEASURE_MS * 100)) + '%');
        live.text('Скорость ' + s.mbps + ' Мбит/с · подключено узлов ' + s.peers + ' · нужно ' + p.entry.need + ' Мбит/с');
    });
}

// Медленный замер ещё не значит медленный интернет: чаще слабая сама раздача. Предел для прикидки ставим,
// только если скорости не хватило при многих подключённых раздающих, и поднимаем, как только увидели больше.
function rememberLine(res, entry) {
    var cap = storedNumber(STORE_CAP);
    var slow = res.reason === 'time' && res.seeders >= CAP_SEEDERS && res.avgMbps < entry.need && res.maxMbps >= 3;

    try {
        if (res.maxMbps > storedNumber(STORE_LINE)) L().Storage.set(STORE_LINE, res.maxMbps);
        if (cap > 0 ? res.maxMbps > cap : slow) L().Storage.set(STORE_CAP, res.maxMbps);
    } catch (e) {}
}

function play(item) {
    try { item.trigger('hover:enter'); } catch (e) { log('play: ' + e); }
}

function verdictFlow(p, element, item, res) {
    var entry = p.entry;

    if (res.ok) rememberLine(res, entry);

    if (!res.ok) {
        if (LW.health) LW.health.note('speed', 'Скорость раздачи измерить не удалось', 'Фильм запущен без проверки скорости');

        noty('Скорость измерить не удалось, запускаю как есть');
        return play(item);
    }

    var v = SP.verdict(res.avgMbps, entry.need, SP.runtimeMin(p.movie));

    if (v.level === 'smooth') {
        noty('Скорость ' + res.avgMbps + ' Мбит/с при нужных ' + entry.need + ': пойдёт плавно');
        return play(item);
    }

    var rs = reserveAfterMeasure(p, res);

    // человек уже выбрал «Накопить запас и смотреть»: второй раз не спрашиваем
    if (p.mode === 'reserve' && rs.offer) return startReserve(p, element, item, res, rs);

    showVerdict(p, element, item, res, v, rs);
}

// Запас по реальной скорости. offer: стоит предлагать. cap: сколько сервер вообще способен накопить (0 — неизвестно)
function reserveAfterMeasure(p, res) {
    var r = SP.reserve(res.avgMbps, p.entry.need, SP.runtimeMin(p.movie));
    var cap = res.preloadSize || 0;
    var low = r.needed && cap > 0 && cap < r.bytes * 0.5;

    return { r: r, cap: cap, capLow: low, offer: r.needed && r.feasible && !low };
}

function showVerdict(p, element, item, res, v, rs) {
    var entry = p.entry;

    rs = rs || reserveAfterMeasure(p, res);
    var info = VERDICT[v.level] || VERDICT.unknown;
    var box = h('div', 'lw-box');
    var verdictBox = h('div', 'lw-verdict lw-verdict--' + info.cls);

    verdictBox.append(h('b', '', info.mark + ' ' + info.head));
    verdictBox.append(h('div', '', 'Скорость ' + res.avgMbps + ' Мбит/с (пик ' + res.maxMbps + '), фильму нужно около ' + entry.need + '. Подключено узлов: ' + res.peers + ', раздающих: ' + res.seeders + '.'));

    box.append(h('div', 'lw-title', shortText(entry.item.Title, 110)));
    box.append(verdictBox);

    var tipKeys = SP.tips(v, { seeders: res.seeders, peers: res.peers, need: entry.need, have: res.avgMbps });
    var tips = $('<ul class="lw-tips"></ul>');

    // с готовым запасом совет «подождать» заменён блоком ниже; если сервер столько не накопит, говорим об этом
    if (rs.offer) tipKeys = tipKeys.filter(function (k) { return k !== 'wait'; });
    if (rs.capLow) tipKeys.unshift('reserveCap');

    if (rs.offer) box.append(reserveBlock(rs.r));

    tipKeys.slice(0, 4).forEach(function (k) {
        if (TIPS[k]) tips.append(h('li', '', TIPS[k](v, rs)));
    });

    if (tips.children().length) box.append(tips);

    var easier = SP.lighter(p.picked.ranked, res.avgMbps, entry);
    var buttons = [];

    function lighterButton() {
        return {
            name: TXT.lighter + ': ' + shortText(briefOf(easier), 60),
            onSelect: function () {
                closeModal();
                dropTorrent(function () { launch(p.movie, p.picked, easier); });
            }
        };
    }

    var anyway = { name: v.level === 'edge' ? TXT.watch : TXT.anyway, onSelect: function () { closeModal(); play(item); } };

    if (rs.offer) buttons.push({ name: TXT.reserveGo, onSelect: function () { closeModal(); startReserve(p, element, item, res, rs); } });

    if (v.level === 'edge') {
        buttons.push(anyway);

        if (easier) buttons.push(lighterButton());
    } else {
        if (easier) buttons.push(lighterButton());

        buttons.push(anyway);
    }

    buttons.push({ name: TXT.back, onSelect: function () { closeModal(); dropTorrent(function () { showResult(p.movie, p.picked, entry); }); } });

    openModal({ title: '', html: box, buttons: buttons, onBack: function () { closeModal(); } });
}

function pairSize(a, b) {
    if (b >= 1e9) return gbText(a / 1e9) + ' из ' + gbText(b / 1e9) + ' ГБ';

    return Math.round(a / 1e6) + ' из ' + Math.round(b / 1e6) + ' МБ';
}

// ~1 мин 20 с, ~45 с
function etaText(sec) {
    if (!(sec > 0)) return '—';
    if (sec < 60) return '~' + sec + ' с';

    var m = Math.floor(sec / 60);
    var s = Math.round((sec % 60) / 5) * 5;

    if (s === 60) { m++; s = 0; }

    return '~' + m + ' мин' + (s ? ' ' + s + ' с' : '');
}

// Экран «Копим запас»: TorrServer качает начало файла, мы показываем, сколько накоплено, и запускаем плеер сами
function startReserve(p, element, item, res, rs) {
    var url = measureUrl(element.url);
    var net = makeGet();
    var entry = p.entry;

    if (!url || !net) return play(item);

    var finished = false;
    var box = h('div', 'lw-box lw-box--reserve');
    var big = h('div', 'lw-big');
    var num = h('span', 'lw-big__n', '0');
    var bar = $('<div class="lw-bar"><i style="width:0"></i></div>');
    var cards = h('div', 'lw-cards lw-cards--three');
    var saved = statCard('0', TXT.reserveSaved);
    var speed = statCard('—', TXT.reserveSpeed);
    var eta = statCard('—', TXT.reserveEta);
    var capNote = null;

    big.append(num).append(h('small', '', '%'));
    box.append(big);
    box.append(h('div', 'lw-kicker', TXT.reserveKicker));
    box.append(h('div', 'lw-title', TXT.reserveTitle));
    box.append(h('div', 'lw-line', shortText(entry.item.Title, 90) + '. Как только запаса хватит, плеер запустится сам.'));
    box.append(bar);
    cards.append(saved).append(speed).append(eta);
    box.append(cards);

    function stop() {
        finished = true;

        if (cancelMeasure) cancelMeasure();

        cancelMeasure = null;
        net.clear();
    }

    openModal({
        title: '',
        html: box,
        size: 'large',
        buttons: [
            { name: TXT.reserveNow, onSelect: function () { stop(); closeModal(); play(item); } },
            { name: TXT.cancel, onSelect: function () { stop(); closeModal(); dropTorrent(function () {}); } }
        ],
        onBack: function () { stop(); closeModal(); }
    });

    cancelMeasure = SP.accumulate({ url: url, get: net.get, targetBytes: rs.r.bytes, interval: TICK_MS, maxMs: CFG.reserveMaxMs, stallMs: CFG.reserveStallMs }, function (out) {
        if (finished) return;

        finished = true;
        cancelMeasure = null;
        net.clear();
        closeModal();

        if (out.reason === 'cancel') return;

        if (out.reason === 'ready') noty('Запас накоплен: ' + S.formatSize(out.preloaded) + '. Запускаю');
        else noty('Запас перестал расти (' + S.formatSize(out.preloaded) + '), запускаю с тем, что есть');

        play(item);
    }, function (s) {
        if (finished) return;

        num.text(String(s.pct));
        bar.find('i').css('width', s.pct + '%');
        saved.find('b').text(pairSize(s.preloaded, s.target));
        speed.find('b').text(s.mbps + ' Мбит/с');
        eta.find('b').text(etaText(s.etaSec));

        if (s.capped && !capNote) {
            capNote = h('div', 'lw-note', TXT.reserveCapNote);
            box.append(capNote);
        }
    });
}

// Закрыть окно со списком файлов у Лампы: она сама остановит торрент и вернёт фокус
function dropTorrent(next) {
    try { L().Controller.back(); } catch (e) { log('back: ' + e); }

    setTimeout(next, 250);
}

// ---------------------------------------------------------------- запуск плагина

function start() {
    var Lampa = L();

    if (!Lampa || !Lampa.Listener) return;

    try {
        addStyle();
        watchParserClear();

        Lampa.Listener.follow('full', addButton);
        Lampa.Listener.follow('torrent_file', onTorrentFile);

        try {
            if (Lampa.Player && Lampa.Player.listener) Lampa.Player.listener.follow('destroy', function () { setTimeout(refreshNext, 400); });
        } catch (e2) {}
    } catch (e) {
        log('start: ' + e);
    }
}

if (window.appready) start();
else window.Lampa.Listener.follow('app', function (e) {
    if (e.type === 'ready') start();
});

LW.ui = { h: h, openModal: openModal, closeModal: closeModal, noty: noty, shortText: shortText, log: log };
LW.watch = { start: start, openWishes: openWishes, addButton: addButton, prefetchOn: prefetchOn, cachedResults: cachedResults, playNext: playNext, refreshNext: refreshNext };
