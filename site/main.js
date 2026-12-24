// Chrono-Chonks landing page: small progressive enhancements only.
(function () {
  'use strict';

  // --- The Grandfather Clock of Dinner: forever a few minutes before 6:00 ---
  var hour = document.getElementById('hand-hour');
  var min = document.getElementById('hand-min');
  var sec = document.getElementById('hand-sec');
  var readout = document.getElementById('clock-readout');
  var CX = 540, CY = 122;

  function tick() {
    var now = new Date();
    var s = now.getSeconds();
    // Minutes creep from 5:50 to 5:59 once a real minute, then dinner is postponed.
    var m = 50 + Math.floor(s / 6);
    if (sec) sec.setAttribute('transform', 'rotate(' + s * 6 + ' ' + CX + ' ' + CY + ')');
    if (min) min.setAttribute('transform', 'rotate(' + m * 6 + ' ' + CX + ' ' + CY + ')');
    if (hour) hour.setAttribute('transform', 'rotate(' + (150 + m / 2) + ' ' + CX + ' ' + CY + ')');
    if (readout) readout.textContent = '5:' + m;
  }
  if (min && sec) {
    tick();
    setInterval(tick, 1000);
  }

  // --- Keycaps light up when you press the real key ---
  var caps = {};
  Array.prototype.forEach.call(document.querySelectorAll('kbd[data-key]'), function (el) {
    var k = el.getAttribute('data-key');
    (caps[k] = caps[k] || []).push(el);
  });
  var arrows = { arrowup: 'w', arrowleft: 'a', arrowdown: 's', arrowright: 'd' };
  function setKey(e, down) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var k = (e.key || '').toLowerCase();
    k = arrows[k] || k;
    (caps[k] || []).forEach(function (el) { el.classList.toggle('is-down', down); });
  }
  window.addEventListener('keydown', function (e) { setKey(e, true); });
  window.addEventListener('keyup', function (e) { setKey(e, false); });
  window.addEventListener('blur', function () {
    Object.keys(caps).forEach(function (k) {
      caps[k].forEach(function (el) { el.classList.remove('is-down'); });
    });
  });

  // --- Copy button for the code block ---
  Array.prototype.forEach.call(document.querySelectorAll('[data-copy-target]'), function (btn) {
    var target = document.getElementById(btn.getAttribute('data-copy-target'));
    if (!target || !navigator.clipboard) { btn.hidden = true; return; }
    btn.addEventListener('click', function () {
      navigator.clipboard.writeText(target.textContent.trim()).then(function () {
        btn.textContent = 'Copied';
        setTimeout(function () { btn.textContent = 'Copy'; }, 1600);
      }, function () {
        btn.textContent = 'Press Ctrl+C';
      });
    });
  });
})();
