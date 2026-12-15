/* 无跟随循环。移动时沿路径撒星星，点按时迸出一小簇，最后一颗消失就回收整个图层。 */
(() => {
    'use strict';
    if (!Element.prototype.animate) return;
    const colors = ['#ffe579', '#ffbd49', '#fff7ce', '#ffb7a2', '#bafbee'];
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const typing = 'input,textarea,select,[contenteditable="true"],[data-crop]';
    let layer = null, previous = null, last = 0;

    function clear() {
        previous = null;
        if (!layer) return;
        const old = layer;
        layer = null;
        old.remove();
    }

    // 让粒子也能显示在原生对话框上方，不挡住拖拽、输入或关闭弹窗。
    function surface(host) {
        if (layer?.parentElement === host && (!layer.showPopover || layer.matches(':popover-open'))) return;
        clear();
        layer = document.createElement('div');
        layer.className = 'tree-stardust';
        layer.setAttribute('aria-hidden', 'true');
        layer.inert = true;
        host.append(layer);
        if (layer.showPopover) {
            layer.popover = 'manual';
            layer.showPopover();
        }
    }

    function spark(x, y, burst) {
        const random = Math.random;
        const angle = random() * Math.PI * 2;
        const length = burst ? 20 + random() * 25 : 5 + random() * 11;
        const dx = Math.round(Math.cos(angle) * length);
        const dy = Math.round(Math.sin(angle) * length);
        const size = .42 + random() * (burst ? .65 : .45);
        const spin = Math.round(random() * 130 - 65);
        const star = document.createElement('i');
        if (random() < .35) star.className = 'tree-five-point';
        star.style.left = Math.round(x - 16) + 'px';
        star.style.top = Math.round(y - 16) + 'px';
        star.style.color = colors[Math.floor(random() ** 1.6 * colors.length)];
        while (layer.childElementCount >= 30) {
            const oldest = layer.firstElementChild;
            oldest.getAnimations().forEach(item => item.cancel());
            oldest.remove();
        }
        layer.append(star);
        const animation = star.animate([
            { transform: 'translate(0,0) scale(.1)', opacity: .25 },
            { transform: `translate(${dx * .5}px,${dy * .5}px) rotate(${spin / 3}deg) scale(${size})`, opacity: 1, offset: .22 },
            { transform: `translate(${dx}px,${dy + 6}px) rotate(${spin}deg) scale(${size * .58})`, opacity: .7, offset: .65 },
            { transform: `translate(${dx * 1.1}px,${dy + 18}px) rotate(${spin * 1.3}deg) scale(.04)`, opacity: 0 }
        ], { duration: (burst ? 525 : 335) + random() * 190, easing: 'ease-out' });
        animation.onfinish = () => {
            star.remove();
            if (layer && !layer.childElementCount) clear();
        };
    }

    function pointer(e) {
        const burst = e.type === 'pointerdown';
        if (!e.isPrimary || (!burst && e.pointerType === 'touch') || (burst && e.button !== 0)) return;
        if (reduced.matches || document.documentElement.hasAttribute('data-still') ||
            document.hidden || !(e.target instanceof Element) || e.target.closest(typing)) {
            previous = null;
            return;
        }
        const host = e.target.closest('dialog[open]') || document.body;
        if (!host?.isConnected) return;
        const x = e.clientX, y = e.clientY;
        if (burst) {
            surface(host);
            for (let i = 0; i < 8; i++) spark(x, y, true);
        } else if (previous && host === previous.host && e.timeStamp - last < 140) {
            const dx = x - previous.x, dy = y - previous.y;
            const distance = Math.hypot(dx, dy);
            if (distance < 7 || e.timeStamp - last < 16) return;
            surface(host);
            const count = Math.min(3, Math.ceil(distance / 26));
            for (let i = 1; i <= count; i++) spark(x - dx * i / count, y - dy * i / count, false);
        } else {
            surface(host);
            spark(x, y, false);
        }
        last = e.timeStamp;
        previous = { x, y, host };
    }

    for (const name of ['pointerdown', 'pointermove']) {
        document.addEventListener(name, pointer, { passive: true, capture: true });
    }
    document.addEventListener('visibilitychange', clear);
    window.addEventListener('blur', clear);
    reduced.addEventListener?.('change', clear);
})();
