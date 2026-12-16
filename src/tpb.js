/*
 * Раздачи с The Pirate Bay.
 *
 * Свой API у Pirate Bay (apibay.org) не отдаёт заголовок CORS, из Лампы к нему не обратиться,
 * поэтому спрашиваем Torrentio с фильтром providers=thepiratebay. Torrentio ищет не по тексту,
 * а по номеру фильма на IMDb; если в карточке номера нет, берём его у TMDB.
 *
 * Результат приведён к формату парсера Лампы, дальше раздачи идут вместе с остальными.
 */
LW.tpb = (function () {
    var BASE = 'https://torrentio.strem.fun/providers=thepiratebay/stream/';
    var TRACKER = 'The Pirate Bay';
    var TIMEOUT = 8000;
    var TTL = 10 * 60 * 1000;
    var ANNOUNCE = [
        'udp://tracker.opentrackr.org:1337/announce',
        'udp://open.stealth.si:80/announce',
        'udp://tracker.torrent.eu.org:451/announce',
        'udp://exodus.desync.com:6969/announce'
    ];
    var UNIT = { KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776 };

    var cache = {};    // адрес запроса → { at, items }
    var inflight = {}; // адрес запроса → ожидающие ответа
    var ids = {};      // «movie|550» → tt0137523

    function isTv(movie) {
        return !!(movie && (movie.name || movie.number_of_seasons));
    }

    function request(url, ok, fail) {
        var L = window.Lampa;

        try {
            var net = new L.Reguest();

            net.timeout(TIMEOUT);
            net.silent(url, ok, function () { fail(); });
        } catch (e) {
            fail();
        }
    }

    function idKey(movie) {
        return (isTv(movie) ? 'tv' : 'movie') + '|' + (movie && movie.id);
    }

    function knownId(movie) {
        var id = (movie && (movie.imdb_id || (movie.external_ids && movie.external_ids.imdb_id))) || ids[idKey(movie)] || '';

        return /^tt\d+$/.test(id) ? id : '';
    }

    // номера IMDb нет и взять его негде: искать на Pirate Bay нечего
    function noId(movie) {
        var T = window.Lampa && window.Lampa.TMDB;

        return !knownId(movie) && (!movie || !movie.id || !T || !T.api || !T.key || ids[idKey(movie)] === '');
    }

    // done(id, failed): id пустой, если у фильма нет номера IMDb; failed, если TMDB не ответил
    function imdbId(movie, done) {
        var id = knownId(movie);
        var T = window.Lampa && window.Lampa.TMDB;

        if (id || noId(movie)) return done(id, false);

        request(T.api((isTv(movie) ? 'tv/' : 'movie/') + movie.id + '/external_ids?api_key=' + T.key()), function (json) {
            var got = (json && json.imdb_id) || '';

            ids[idKey(movie)] = /^tt\d+$/.test(got) ? got : '';

            done(knownId(movie), false);
        }, function () { done('', true); });
    }

    function urlFor(movie, id, season, episode) {
        if (!isTv(movie)) return BASE + 'movie/' + id + '.json';

        return BASE + 'series/' + id + ':' + (season || 1) + ':' + (episode || 1) + '.json';
    }

    function toItem(stream) {
        var text = ((stream && stream.title) || '') + '';
        var hash = ((stream && stream.infoHash) || '') + '';
        var title = text.split('\n')[0].replace(/^\s+|\s+$/g, '');
        var seeds = text.match(/👤\s*(\d+)/);
        var size = text.match(/💾\s*([\d.,]+)\s*([KMGT]B)/);

        if (!/^[a-f0-9]{40}$/i.test(hash) || !title) return null;

        var n = seeds ? parseInt(seeds[1], 10) : 0;
        var bytes = size ? Math.round(parseFloat(size[1].replace(',', '.')) * UNIT[size[2]]) : 0;
        var magnet = 'magnet:?xt=urn:btih:' + hash.toLowerCase() + '&dn=' + encodeURIComponent(title);

        ANNOUNCE.forEach(function (t) { magnet += '&tr=' + encodeURIComponent(t); });

        var item = { Title: title, title: title, Size: bytes, Seeders: n, Peers: n, Tracker: TRACKER, MagnetUri: magnet, PublishDate: '', lw_tpb: true };
        var L = window.Lampa;

        // метка «Смотрели», как у раздач из парсера
        try { item.hash = L.Utils.hash(title); } catch (e) {}

        return item;
    }

    function parse(json, movie, episode) {
        var out = [];

        ((json && json.streams) || []).forEach(function (s) {
            var item = toItem(s);

            if (!item) return;

            // серия не выбрана, спрашивали про первую: раздачи из одной серии здесь только мешают
            if (isTv(movie) && !episode && /(^|[^a-z0-9])(s\d{1,2}[ ._-]?e\d{1,3}|\d{1,2}x\d{2})/i.test(item.Title)) return;

            out.push(item);
        });

        return out;
    }

    function cached(movie, season, episode) {
        if (noId(movie)) return [];

        var id = knownId(movie);
        var hit = id && cache[urlFor(movie, id, season, episode) + '|' + (episode || 0)];

        return hit && new Date().getTime() - hit.at < TTL ? hit.items : null;
    }

    // done(items, failed). Всегда отвечает один раз; failed: сеть или Torrentio не ответили.
    function find(movie, season, episode, done) {
        imdbId(movie, function (id, failed) {
            if (!id) return done([], failed);

            var ready = cached(movie, season, episode);

            if (ready) return done(ready, false);

            var key = urlFor(movie, id, season, episode) + '|' + (episode || 0);

            if (inflight[key]) return inflight[key].push(done);

            inflight[key] = [done];

            function end(items, bad) {
                var list = inflight[key] || [];

                delete inflight[key];

                // пустой ответ тоже ответ: иначе фильм, которого нет на Pirate Bay, каждый раз искался бы заново
                if (!bad) cache[key] = { at: new Date().getTime(), items: items };

                list.forEach(function (fn) { fn(items, bad); });
            }

            request(urlFor(movie, id, season, episode), function (json) {
                end(parse(json, movie, episode), !(json && json.streams));
            }, function () { end([], true); });
        });
    }

    return { TRACKER: TRACKER, find: find, cached: cached, parse: parse, urlFor: urlFor };
})();
