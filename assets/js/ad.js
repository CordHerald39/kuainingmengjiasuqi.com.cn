/*!
 * ad.js — 快柠檬加速器 · 全站广告位控制
 *
 * 设计目标（按要求）：
 *   1. 每次打开页面都弹窗
 *   2. 每次刷新（F5 / Ctrl+R / 地址栏回车 / 从搜索落地）都重新弹
 *   3. 从 bfcache 返回（前进后退）也重新弹
 *
 * 实现要点：
 *   - 全程不写 localStorage / sessionStorage / document.cookie / IndexedDB，
 *     因此不存在「关闭一次就不再弹」的记忆，也就无需任何反记忆逻辑。
 *   - 弹窗在 HTML 里是 hidden 状态，正文与内链先完整输出给爬虫和首屏，
 *     JS 到 DOMContentLoaded 之后再延迟触发，不阻塞 LCP、不影响抓取。
 *   - 关闭动作只作用于当前这次文档实例；刷新即产生新实例，重新触发。
 *   - 键盘可达：Esc 关闭、Tab 焦点圈定在弹窗内、关闭后焦点回到原处。
 *   - 无 JS 时节流降级：<noscript> 内联样式直接把遮罩显示出来，同样是「每次打开都弹」。
 */
(function () {
  'use strict';

  var POPUP_DELAY = 900;    // 首屏渲染完成后再弹，避免抢占 LCP
  var CORNER_DELAY = 2400;  // 侧边悬浮广告稍后出现
  var TOP_DELAY = 300;      // 返回顶部按钮的滚动阈值绑定

  function ready(fn) {
    if (document.readyState !== 'loading') { fn(); return; }
    document.addEventListener('DOMContentLoaded', fn, { once: true });
  }

  /* ------------------------------------------------------------ 弹窗广告 */
  function initPopup() {
    var mask = document.getElementById('ad-popup');
    if (!mask) { return; }

    var box = mask.querySelector('.popup-content');
    var closeBtn = mask.querySelector('.popup-close');
    var opened = false;
    var lastFocus = null;
    var timer = null;

    function onKeydown(e) {
      if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); close(); return; }
      if (e.key !== 'Tab' || !box) { return; }
      var focusables = box.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (!focusables.length) { return; }
      var first = focusables[0];
      var last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    }

    function onMaskClick(e) {
      if (e.target === mask) { close(); }
    }

    function open() {
      if (opened) { return; }
      opened = true;
      lastFocus = document.activeElement;
      mask.hidden = false;
      // 强制一次重排，让 .is-open 的过渡生效
      void mask.offsetWidth;
      mask.classList.add('is-open');
      document.body.classList.add('is-locked');
      if (closeBtn) { closeBtn.focus({ preventScroll: true }); }
      document.addEventListener('keydown', onKeydown);
      mask.addEventListener('click', onMaskClick);
    }

    function close() {
      if (!opened) { return; }
      opened = false;
      mask.classList.remove('is-open');
      mask.hidden = true;
      document.body.classList.remove('is-locked');
      document.removeEventListener('keydown', onKeydown);
      mask.removeEventListener('click', onMaskClick);
      if (lastFocus && typeof lastFocus.focus === 'function') {
        try { lastFocus.focus({ preventScroll: true }); } catch (err) { /* noop */ }
      }
    }

    if (closeBtn) {
      closeBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        close();
      });
    }

    timer = window.setTimeout(open, POPUP_DELAY);

    // bfcache 返回：页面被整体恢复时不会重跑脚本，这里手动重置再弹一次
    window.addEventListener('pageshow', function (e) {
      if (e.persisted) {
        window.clearTimeout(timer);
        opened = false;
        mask.classList.remove('is-open');
        mask.hidden = true;
        document.body.classList.remove('is-locked');
        document.removeEventListener('keydown', onKeydown);
        mask.removeEventListener('click', onMaskClick);
        timer = window.setTimeout(open, 500);
      }
    });

    // 页面从后台切回前台（切标签 / 切窗口）时也补弹一次，符合「每次回到页面都弹」
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && !opened && !mask.dataset.shown) {
        // 只在文档确实是新实例时补弹，避免用户关掉后又被打扰 —— 通过 mask.dataset 标记
        mask.dataset.shown = '1';
        window.setTimeout(open, 200);
      }
    });

    // 广告图已本地化，此处保留兜底：极端情况下主图不可用则回退到同目录 PNG
    var img = mask.querySelector('.popup-image');
    if (img) {
      img.addEventListener('error', function () {
        if (img.dataset.fallbackApplied === '1') { return; }
        img.dataset.fallbackApplied = '1';
        var fb = img.getAttribute('data-fallback');
        if (fb && !img.src.endsWith(fb.split('/').pop())) { img.src = fb; }
      });
    }

    // 广告点击埋点（不拦截跳转）
    var links = mask.querySelectorAll('a[href]');
    Array.prototype.forEach.call(links, function (a) {
      a.addEventListener('click', function () {
        if (window.dataLayer && typeof window.dataLayer.push === 'function') {
          window.dataLayer.push({ event: 'ad_click', ad_slot: 'popup', ad_href: a.href });
        }
      });
    });
  }

  /* -------------------------------------------------------- 侧边悬浮广告 */
  function initCorner() {
    var corner = document.getElementById('corner-ad');
    if (!corner) { return; }

    var btn = corner.querySelector('.corner-close');
    var timer = window.setTimeout(function () { corner.hidden = false; }, CORNER_DELAY);

    if (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        window.clearTimeout(timer);
        corner.hidden = true;
      });
    }
  }

  /* -------------------------------------------------------- 正文广告位埋点 */
  function initSlots() {
    var slots = document.querySelectorAll('.ad-slot a[target="_blank"], .ad-rail a[target="_blank"]');
    Array.prototype.forEach.call(slots, function (a) {
      a.addEventListener('click', function () {
        if (window.dataLayer && typeof window.dataLayer.push === 'function') {
          window.dataLayer.push({ event: 'ad_click', ad_slot: 'inline', ad_href: a.href });
        }
      });
    });
  }

  /* ------------------------------------------------------------ 返回顶部 */
  function initToTop() {
    var btn = document.querySelector('.to-top');
    if (!btn) { return; }

    function onScroll() {
      if (window.scrollY > 620) {
        btn.classList.add('is-visible');
      } else {
        btn.classList.remove('is-visible');
      }
    }

    btn.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    window.addEventListener('scroll', onScroll, { passive: true });
    window.setTimeout(onScroll, TOP_DELAY);
  }

  /* ---------------------------------------------------------------- 导航 */
  function initNav() {
    var toggle = document.querySelector('.nav-toggle');
    var links = document.getElementById('nav-links');
    if (!toggle || !links) { return; }

    toggle.addEventListener('click', function () {
      var open = links.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? '收起导航菜单' : '展开导航菜单');
    });
  }

  ready(function () {
    initPopup();
    initCorner();
    initSlots();
    initToTop();
    initNav();
  });
})();
