/* 本地制作挂件。只有用户确认的成品会交给树的编辑器。 */
(() => {
    'use strict';
    const EDGE = 320;
    const MAX_BYTES = 12 * 1024 * 1024;
    const MAX_OUTPUT = 48 * 1024;
    const CREAM = '#fff5d9', GOLD = '#e0a042', BRASS = '#784124', RED = '#c8322e';

    function canvas(size) {
        const item = document.createElement('canvas');
        item.width = item.height = size;
        return item;
    }

    // 读取前 512 KiB 的尺寸信息，拒绝巨幅压缩图片和浏览器能加载的脚本文档。
    function dimensions(buffer) {
        const v = new DataView(buffer);
        const bytes = i => v.getUint32(i);
        if (v.byteLength < 30) return null;
        if (bytes(0) === 0x89504e47 && bytes(4) === 0x0d0a1a0a && bytes(12) === 0x49484452) {
            return [bytes(16), bytes(20), 'image/png'];
        }
        if (bytes(0) === 0x52494646 && bytes(8) === 0x57454250) {
            const le = i => v.getUint16(i, true);
            const tri = i => le(i) + v.getUint8(i + 2) * 65536;
            if (bytes(12) === 0x56503858) return [1 + tri(24), 1 + tri(27), 'image/webp'];
            if (bytes(12) === 0x5650384c) {
                const size = v.getUint32(21, true);
                return [1 + (size & 16383), 1 + ((size >>> 14) & 16383), 'image/webp'];
            }
            if (bytes(12) === 0x56503820) return [le(26) & 16383, le(28) & 16383, 'image/webp'];
        }
        if (v.getUint16(0) === 0xffd8) {
            let i = 2;
            while (i + 9 < v.byteLength && v.getUint8(i) === 0xff) {
                const marker = v.getUint8(++i);
                if (marker === 0xff) continue;
                const length = v.getUint16(++i);
                if (length < 2) break;
                if ([0xc0, 0xc1, 0xc2].includes(marker)) {
                    return [v.getUint16(i + 5), v.getUint16(i + 3), 'image/jpeg'];
                }
                i += length;
            }
        }
        return null;
    }

    function checkSize(w, h) {
        if (!w || !h || Math.max(w, h) > 8192 || w * h > 24000000) {
            throw Error('请先缩小图片，最长边不超过 8192 像素，总像素不超过 2400 万。');
        }
    }

    async function readImage(file) {
        if (file.size > MAX_BYTES) throw Error('图片超过 12 MB，请先裁剪或压缩。');
        const info = dimensions(await file.slice(0, 512 * 1024).arrayBuffer());
        if (!info) throw Error('请使用 JPG、PNG 或 WebP 静态图片。');
        checkSize(info[0], info[1]);
        const url = URL.createObjectURL(file.slice(0, file.size, info[2]));
        const image = new Image();
        try {
            image.src = url;
            await image.decode().catch(() => { throw Error('这张图片打不开，请换一张。'); });
            const w = image.naturalWidth, h = image.naturalHeight;
            checkSize(w, h);
            const fit = Math.min(1, 1600 / Math.max(w, h));
            const source = canvas(Math.max(1, Math.round(w * fit)));
            source.height = Math.max(1, Math.round(h * fit));
            const ctx = source.getContext('2d');
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(image, 0, 0, source.width, source.height);
            return source;
        } finally {
            image.removeAttribute('src');
            URL.revokeObjectURL(url);
        }
    }

    // 统计图片边缘主色，沿四邻域向内去底，隔着深色轮廓的白色区域仍然保留。
    function clearBackground(data, bounds, tolerance) {
        const [l, t, r, b] = bounds;
        const edge = [];
        for (let x = l; x <= r; x++) edge.push(t * EDGE + x, b * EDGE + x);
        for (let y = t + 1; y < b; y++) edge.push(y * EDGE + l, y * EDGE + r);
        const freq = new Map();
        let common = 0, best = -1;
        for (const index of edge) {
            const i = index * 4;
            if (data[i + 3] < 128) continue;
            const k = (data[i] >> 4) * 256 + (data[i + 1] >> 4) * 16 + (data[i + 2] >> 4);
            const count = (freq.get(k) || 0) + 1;
            freq.set(k, count);
            if (count > common) { common = count; best = i; }
        }
        if (best < 0) return;
        const red = data[best], green = data[best + 1], blue = data[best + 2];
        const queue = new Int32Array(EDGE * EDGE);
        let tail = 0;
        function visit(n) {
            const i = n * 4;
            if (!data[i + 3] || Math.abs(red - data[i]) > tolerance ||
                Math.abs(green - data[i + 1]) > tolerance || Math.abs(blue - data[i + 2]) > tolerance) return;
            data[i + 3] = 0;
            queue[tail++] = n;
        }
        for (const n of edge) visit(n);
        for (let head = 0; head < tail; head++) {
            const n = queue[head], x = n % EDGE;
            if (x > l) visit(n - 1);
            if (x < r) visit(n + 1);
            if (n >= (t + 1) * EDGE) visit(n - EDGE);
            if (n < b * EDGE) visit(n + EDGE);
        }
    }

    // 先使用高质量缩小，再对非透明格按 RGB 色差切成最多 24 个色组。
    function pixelate(input, size) {
        // 去底后的主体可能只占原图一小部分，去掉透明留白再采样。
        const box = extent(input);
        if (!box) return null;
        const result = canvas(size);
        const ctx = result.getContext('2d', { willReadFrequently: true });
        ctx.imageSmoothingQuality = 'high';
        const fit = size / Math.max(box[2], box[3]);
        const w = Math.max(1, Math.round(box[2] * fit)), h = Math.max(1, Math.round(box[3] * fit));
        ctx.drawImage(input, ...box, Math.floor((size - w) / 2), Math.floor((size - h) / 2), w, h);
        const pixels = ctx.getImageData(0, 0, size, size);
        const d = pixels.data, opaque = [];
        for (let i = 0; i < d.length; i += 4) {
            d[i + 3] = d[i + 3] < 96 ? 0 : 255;
            if (d[i + 3]) opaque.push(i);
        }
        function split(group, budget) {
            if (group.length < 2) return;
            let channel = 0, span = 0;
            for (let c = 0; c < 3; c++) {
                let min = 255, max = 0;
                for (const i of group) {
                    min = Math.min(min, d[i + c]);
                    max = Math.max(max, d[i + c]);
                }
                if (max - min > span) { span = max - min; channel = c; }
            }
            if (budget > 1 && span > 12) {
                group.sort((a, b) => d[a + channel] - d[b + channel]);
                const mid = (d[group[0] + channel] + d[group[group.length - 1] + channel]) / 2;
                const cut = group.findIndex(i => d[i + channel] > mid);
                split(group.slice(0, cut), Math.floor(budget / 2));
                split(group.slice(cut), Math.ceil(budget / 2));
            } else {
                for (let c = 0; c < 3; c++) {
                    const mean = group.reduce((sum, i) => sum + d[i + c], 0) / group.length;
                    for (const i of group) d[i + c] = mean;
                }
            }
        }
        split(opaque, 24);
        ctx.putImageData(pixels, 0, 0);
        return opaque.length ? result : null;
    }

    function ribbon(ctx, bow) {
        ctx.save();
        ctx.translate(112, 18);
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.ellipse(0, -1, 8, 11, 0, 0, Math.PI * 2);
        ctx.strokeStyle = BRASS; ctx.lineWidth = 6; ctx.stroke();
        ctx.strokeStyle = GOLD; ctx.lineWidth = 4; ctx.stroke();
        ctx.strokeStyle = CREAM; ctx.lineWidth = 1; ctx.stroke();
        ctx.translate(0, 10);
        ctx.strokeStyle = BRASS;
        ctx.lineWidth = 2;
        if (bow) for (const sign of [-1, 1]) {
            ctx.save();
            ctx.scale(sign, 1);
            ctx.fillStyle = RED;
            ctx.beginPath(); ctx.moveTo(0, 0);
            ctx.bezierCurveTo(23, -24, 41, -14, 38, -2);
            ctx.bezierCurveTo(35, 11, 15, 6, 0, 3);
            ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#ff8a63';
            ctx.beginPath(); ctx.moveTo(7, -3);
            ctx.quadraticCurveTo(28, -19, 34, -8);
            ctx.quadraticCurveTo(25, -12, 7, -3); ctx.fill();
            ctx.restore();
        }
        ctx.fillStyle = bow ? RED : GOLD;
        ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = CREAM;
        ctx.fillRect(-3, -4, 5, 2);
        ctx.restore();
    }

    function extent(layer) {
        const size = layer.width;
        const data = layer.getContext('2d').getImageData(0, 0, size, size).data;
        let l = size, r = -1, t = size, b = -1;
        for (let k = 3, i = 0; k < data.length; k += 4, i++) {
            if (data[k] < 28) continue;
            const x = i % size, y = Math.floor(i / size);
            l = Math.min(l, x); r = Math.max(r, x);
            t = Math.min(t, y); b = Math.max(b, y);
        }
        return r < l ? null : [l, t, r - l + 1, b - t + 1];
    }

    function makeCharm(target, crop, state) {
        const ctx = target.getContext('2d');
        ctx.clearRect(0, 0, 224, 224);
        const pixel = state.style === 'pixel', frame = state.style === 'frame';
        const art = pixel ? pixelate(crop, state.pixels) : crop;
        const box = art && extent(art);
        if (!box) return false;
        const ring = state.trim !== 'none';
        const outset = frame ? 8 : state.outline ? 5 : 0;
        const top = ring ? 36 : 6;
        const space = 218 - top - (frame ? 12 : 0);
        const scale = Math.min((212 - 2 * outset) / box[2], (space - 2 * outset) / box[3]);
        const w = Math.round(box[2] * scale), h = Math.round(box[3] * scale);
        const x = Math.round((224 - w) / 2), y = Math.round(top + (space - h) / 2);
        ctx.imageSmoothingEnabled = !pixel;
        if (frame) {
            ctx.fillStyle = '#c6a87b';
            ctx.fillRect(x - 8, y - 6, w + 16, h + 28);
            ctx.fillStyle = CREAM;
            ctx.fillRect(x - 8, y - 8, w + 16, h + 28);
            ctx.fillStyle = '#eedabb';
            ctx.fillRect(x, y, w, h);
        } else if (outset) {
            for (let i = 0; i < 12; i++) {
                const angle = i * Math.PI / 6;
                ctx.drawImage(art, ...box, x + Math.round(Math.cos(angle) * outset),
                    y + Math.round(Math.sin(angle) * outset), w, h);
            }
            ctx.globalCompositeOperation = 'source-in';
            ctx.fillStyle = CREAM;
            ctx.fillRect(0, 0, 224, 224);
            ctx.globalCompositeOperation = 'source-over';
        }
        ctx.drawImage(art, ...box, x, y, w, h);
        if (ring) {
            const pixels = ctx.getImageData(0, 0, 224, 224).data;
            let attachmentX = 112, attachmentY = y, cost = Infinity;
            for (let row = Math.max(0, y - outset); row < y + h; row++) {
                if (row > cost) break;
                for (let col = x; col < x + w; col++) {
                    if (pixels[(row * 224 + col) * 4 + 3] < 90) continue;
                    const value = row + 1.5 * Math.abs(col - 112);
                    if (value < cost) { cost = value; attachmentX = col; attachmentY = row; }
                }
            }
            ctx.globalCompositeOperation = 'destination-over';
            ctx.beginPath(); ctx.moveTo(112, 28); ctx.lineTo(attachmentX, attachmentY + 2);
            ctx.lineWidth = 5; ctx.strokeStyle = BRASS; ctx.stroke();
            ctx.lineWidth = 3; ctx.strokeStyle = GOLD; ctx.stroke();
            ctx.globalCompositeOperation = 'source-over';
            ribbon(ctx, state.trim === 'bow');
        }
        return true;
    }

    function encode(target) {
        // 先保留无损 PNG，超出上限再转 WebP 或缩小尺寸。透明通道一直保留。
        for (const size of [224, 160, 96]) {
            const image = size === 224 ? target : canvas(size);
            if (image !== target) image.getContext('2d').drawImage(target, 0, 0, size, size);
            for (const type of ['image/png', 'image/webp']) {
                const data = image.toDataURL(type, 0.9);
                if (/^data:image\/(png|webp);base64,/.test(data) && data.length * .75 < MAX_OUTPUT) return data;
            }
        }
        throw Error('无法压缩这张图，请换张图试试。');
    }
    const layout = `
        <div class="tw-top">
            <h2 id="tw-title">挂件工坊</h2>
            <button type="button" data-close aria-label="关闭挂件工坊">×</button>
        </div>
        <input type="file" accept="image/jpeg,image/png,image/webp" hidden>
        <div class="tw-body">
            <button type="button" data-pick class="tw-pick" autofocus>
                <svg viewBox="0 0 100 82" width="94" height="78" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="2.4" aria-hidden="true">
                    <ellipse cx="50" cy="10" rx="6" ry="8"/><path d="M50 17C22 4 27 29 50 17C78 4 73 29 50 17V26"/>
                    <rect x="18" y="26" width="64" height="52" rx="2"/>
                    <path d="M24 32H76V66H24ZM24 61L42 44L55 58L63 50L76 62"/><circle cx="62" cy="41" r="4"/>
                </svg>
                <strong>选择一张图片</strong>
                <span>可拖入 JPG、PNG 或 WebP，最大 12 MB</span>
            </button>
            <div class="tw-editor" hidden>
                <div class="tw-pictures">
                    <canvas width="320" height="320" data-crop tabindex="0" aria-label="裁剪图片，可拖动或按方向键平移"></canvas>
                    <div class="tw-sample">
                        <canvas width="224" height="224" data-result role="img" aria-label="挂件预览"></canvas>
                        <span>成品预览</span>
                    </div>
                </div>
                <section class="tw-move">
                    <label class="tw-slider">缩放<input type="range" data-zoom min="1" max="8" value="1" step=".05"><output>1.0×</output></label>
                    <div class="tw-row">
                        <button type="button" data-rotate>转 90°</button>
                        <button type="button" data-erase aria-pressed="false">橡皮擦</button>
                        <button type="button" data-undo disabled>撤销</button>
                        <button type="button" data-reset>重置</button>
                    </div>
                    <p class="tw-help">拖动或按方向键调整取景。</p>
                </section>
                <section class="tw-options">
                    <div class="tw-row" role="group" aria-label="挂件样式" data-group="style">
                        <button type="button" value="sticker" aria-pressed="true">原画贴纸</button>
                        <button type="button" value="pixel" aria-pressed="false">像素画</button>
                        <button type="button" value="frame" aria-pressed="false">拍立得</button>
                    </div>
                    <div class="tw-row" role="group" aria-label="像素精度" data-group="pixels" hidden>
                        <button type="button" value="32" aria-pressed="false">32 × 32</button>
                        <button type="button" value="48" aria-pressed="true">48 × 48</button>
                        <button type="button" value="64" aria-pressed="false">64 × 64</button>
                    </div>
                    <div class="tw-toggles">
                        <label><input type="checkbox" data-cut>去纯色背景</label>
                        <label><input type="checkbox" data-outline checked>奶油描边</label>
                    </div>
                    <label class="tw-slider" hidden>去底强度<input type="range" data-threshold min="4" max="112" value="36"></label>
                    <div class="tw-row" role="group" aria-label="挂环" data-group="trim">
                        <button type="button" value="bow" aria-pressed="true">蝴蝶结</button>
                        <button type="button" value="loop" aria-pressed="false">金环</button>
                        <button type="button" value="none" aria-pressed="false">无挂环</button>
                    </div>
                </section>
            </div>
            <p class="tw-info">原图只在本机处理。也可去 <a target="_blank" rel="noopener noreferrer" href="https://www.photopea.com/">Photopea 抠图 ↗</a>，再选透明 PNG。</p>
            <p class="tw-msg" role="status" aria-live="polite"></p>
        </div>
        <div class="tw-footer" hidden>
            <button type="button" data-pick>换张图片</button>
            <button type="button" data-save disabled>用这个挂件</button>
        </div>`;

    function open({ onSave, enclosed = false } = {}) {
        if (document.querySelector('.tw-workshop[open]')) return;
        const modal = document.createElement('dialog');
        modal.className = 'tw-workshop';
        modal.setAttribute('aria-labelledby', 'tw-title');
        modal.innerHTML = layout;
        document.body.append(modal);
        const $ = selector => modal.querySelector(selector);
        const input = $('input[type="file"]'), save = $('[data-save]'), msg = $('.tw-msg');
        $('#tw-title').textContent = enclosed ? '信内照片' : '挂件工坊';
        save.textContent = enclosed ? '放进信里' : '用作公开挂件';
        $('.tw-info').prepend(enclosed ? '照片跟随信件的可见范围。' : '挂件图片对所有来访者可见，私密照片请放进信里。');
        const crop = $('[data-crop]'), result = $('[data-result]');
        const context = crop.getContext('2d', { willReadFrequently: true });
        result.getContext('2d', { willReadFrequently: true });
        const zoom = $('[data-zoom]'), cut = $('[data-cut]'), outline = $('[data-outline]');
        const state = { style: 'sticker', pixels: '48', trim: 'bow' };
        let image, dx, dy, rotation, scale, inv, drag, loading = false, raf = 0, valid = false;
        let erasing = false, strokes = [];

        function pan(x, y) {
            // 约束图片至少留一部分在取景框内。
            const w = (rotation % 2 ? image.height : image.width) * scale;
            const h = (rotation % 2 ? image.width : image.height) * scale;
            const a = (EDGE + w) / 2 - 18, b = (EDGE + h) / 2 - 18;
            dx = Math.max(-a, Math.min(a, x));
            dy = Math.max(-b, Math.min(b, y));
        }

        function render() {
            if (raf) cancelAnimationFrame(raf);
            raf = 0;
            if (!image || !modal.open) return;
            scale = EDGE / Math.max(image.width, image.height) * Number(zoom.value);
            pan(dx, dy);
            context.clearRect(0, 0, EDGE, EDGE);
            context.save();
            context.translate(EDGE / 2 + dx, EDGE / 2 + dy);
            context.rotate(rotation * Math.PI / 2);
            context.scale(scale, scale);
            context.translate(-image.width / 2, -image.height / 2);
            const transform = context.getTransform();
            inv = transform.inverse();
            context.drawImage(image, 0, 0);
            context.restore();
            if (cut.checked) {
                const a = transform.transformPoint({ x: 0, y: 0 });
                const b = transform.transformPoint({ x: image.width, y: image.height });
                const bytes = context.getImageData(0, 0, EDGE, EDGE);
                clearBackground(bytes.data, [
                    Math.max(0, Math.round(Math.min(a.x, b.x))),
                    Math.max(0, Math.round(Math.min(a.y, b.y))),
                    Math.min(EDGE - 1, Math.round(Math.max(a.x, b.x)) - 1),
                    Math.min(EDGE - 1, Math.round(Math.max(a.y, b.y)) - 1)
                ], Number($('[data-threshold]').value));
                context.putImageData(bytes, 0, 0);
            }
            // 笔迹以原图坐标记录。拖动、缩放或旋转时，擦去的区域会跟着图片移动。
            context.save();
            context.setTransform(transform);
            context.globalCompositeOperation = 'destination-out';
            context.lineCap = context.lineJoin = 'round';
            for (const stroke of strokes) {
                context.lineWidth = stroke.width;
                context.stroke(stroke.path);
            }
            context.restore();
            state.outline = outline.checked;
            valid = makeCharm(result, crop, state);
            save.disabled = loading || !valid;
            $('[data-undo]').disabled = !strokes.length;
            $('output').textContent = Number(zoom.value).toFixed(1) + '×';
            msg.textContent = valid ? '' : '看不到图案，请调整取景、减弱去底强度或重置。';
        }

        function schedule() {
            if (!raf) raf = requestAnimationFrame(render);
        }

        function setEraser(enabled) {
            erasing = enabled;
            crop.classList.toggle('tw-erasing', enabled);
            $('[data-erase]').setAttribute('aria-pressed', String(enabled));
            $('.tw-help').textContent = enabled ? '涂抹擦去多余部分，再点橡皮擦退出。' : '拖动或按方向键调整取景。';
        }

        function reset() {
            drag = null;
            dx = dy = rotation = 0;
            zoom.value = 1;
            cut.checked = false;
            $('[data-threshold]').value = 36;
            $('[data-threshold]').parentElement.hidden = true;
            strokes = [];
            setEraser(false);
            render();
        }

        async function select(file) {
            if (!file || loading) return;
            loading = save.disabled = true;
            msg.textContent = '正在读取图片…';
            try {
                const source = await readImage(file);
                if (!modal.open) return;
                image = source;
                $('.tw-pick').hidden = true;
                $('.tw-editor').hidden = $('.tw-footer').hidden = false;
                reset();
                crop.focus({ preventScroll: true });
            } catch (error) {
                msg.textContent = error.message;
            } finally {
                loading = false;
                save.disabled = !valid;
            }
        }

        for (const pick of modal.querySelectorAll('[data-pick]')) pick.onclick = () => input.click();
        input.onchange = () => { select(input.files[0]); input.value = ''; };
        modal.ondragover = e => e.preventDefault();
        modal.ondrop = e => { e.preventDefault(); select(e.dataTransfer.files[0]); };
        modal.onpaste = e => select(e.clipboardData?.files[0]);
        for (const row of modal.querySelectorAll('[data-group]')) {
            row.onclick = e => {
                const btn = e.target.closest('button');
                if (!btn) return;
                state[row.dataset.group] = row.dataset.group === 'pixels' ? Number(btn.value) : btn.value;
                for (const item of row.children) item.setAttribute('aria-pressed', String(item === btn));
                $('[data-group="pixels"]').hidden = state.style !== 'pixel';
                outline.parentElement.hidden = state.style === 'frame';
                schedule();
            };
        }
        cut.onchange = () => { $('[data-threshold]').parentElement.hidden = !cut.checked; schedule(); };
        outline.onchange = $('[data-threshold]').oninput = schedule;
        zoom.oninput = () => {
            // 缩放时将当前取景框中心的内容留在原位。
            const factor = EDGE * zoom.value / Math.max(image.width, image.height) / scale;
            dx *= factor; dy *= factor; scale *= factor;
            schedule();
        };
        $('[data-rotate]').onclick = () => {
            rotation = (rotation + 1) % 4;
            [dx, dy] = [-dy, dx];
            render();
        };
        $('[data-erase]').onclick = () => setEraser(!erasing);
        $('[data-undo]').onclick = () => { strokes.pop(); schedule(); };
        $('[data-reset]').onclick = reset;
        crop.onkeydown = e => {
            const step = e.shiftKey ? 20 : 4;
            const changes = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
            const change = changes[e.key];
            if (!change) return;
            e.preventDefault(); e.stopPropagation();
            pan(dx + change[0], dy + change[1]); schedule();
        };
        function point(e) {
            const rect = crop.getBoundingClientRect();
            return { x: EDGE * (e.clientX - rect.left) / rect.width, y: EDGE * (e.clientY - rect.top) / rect.height };
        }
        crop.onpointerdown = e => {
            if (drag || e.button !== 0 || !image) return;
            crop.setPointerCapture(e.pointerId);
            const start = point(e);
            drag = { id: e.pointerId, start, dx, dy };
            if (erasing) {
                const p = inv.transformPoint(start);
                const path = new Path2D();
                path.moveTo(p.x, p.y);
                path.lineTo(p.x + .01, p.y);
                drag.stroke = { width: 26 / scale, path };
                strokes.push(drag.stroke);
                schedule();
            }
        };
        crop.onpointermove = e => {
            if (drag?.id !== e.pointerId) return;
            const current = point(e);
            if (drag.stroke) {
                const p = inv.transformPoint(current);
                drag.stroke.path.lineTo(p.x, p.y);
            } else {
                pan(drag.dx + current.x - drag.start.x, drag.dy + current.y - drag.start.y);
            }
            schedule();
        };
        crop.onlostpointercapture = () => { drag = null; };
        save.onclick = () => {
            if (!image || loading) return;
            render();
            if (!valid) return;
            let data;
            try { data = encode(result); }
            catch (error) { msg.textContent = error.message; return; }
            modal.close();
            onSave?.(data);
        };
        $('[data-close]').onclick = () => modal.close();
        modal.onclose = () => {
            cancelAnimationFrame(raf);
            image = null; drag = null; strokes = [];
            modal.remove();
        };
        modal.showModal();
    }
    window.TreeWorkshop = { open };
})();
