(function (root, factory) {
    'use strict';
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.BreakoutStorage = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';
    const BEST_KEY = 'ltto.arcade.breakout.best';
    const MUTED_KEY = 'ltto.arcade.breakout.muted';
    const MAX_SCORE = 1560;
    const READ_FAILED = {};

    function validBest(raw) {
        if (typeof raw !== 'string' || raw.length > 64 || !/^(0|[1-9]\d*)$/.test(raw)) return 0;
        const value = Number(raw);
        return Number.isInteger(value) && value >= 0 && value <= MAX_SCORE ? value : 0;
    }

    function createStore(storageProvider = () => localStorage) {
        let best = 0;
        let muted = true;
        let available = true;
        let unsavedMuted = false;

        function read(key) {
            try {
                return storageProvider().getItem(key);
            } catch (_) {
                available = false;
                return READ_FAILED;
            }
        }

        function write(key, value) {
            try {
                storageProvider().setItem(key, value);
                return true;
            } catch (_) {
                available = false;
                return false;
            }
        }

        function refreshBest() {
            best = Math.max(best, validBest(read(BEST_KEY)));
        }

        return {
            get available() { return available; },
            load() {
                refreshBest();
                const storedMuted = read(MUTED_KEY);
                // 写入失败后保留本次会话偏好，不能让磁盘旧值覆盖它。
                if (!unsavedMuted && storedMuted !== READ_FAILED) muted = storedMuted !== 'false';
                return { best, muted };
            },
            saveBest(value) {
                // 多标签页顺序写入时，先合并其他页面刚保存的更高纪录。
                refreshBest();
                if (!Number.isInteger(value) || value < 0 || value > MAX_SCORE) return best;
                best = Math.max(best, value);
                write(BEST_KEY, String(best));
                return best;
            },
            saveMuted(value) {
                if (typeof value !== 'boolean') return;
                muted = value;
                unsavedMuted = !write(MUTED_KEY, String(value));
            }
        };
    }

    return { createStore };
});
