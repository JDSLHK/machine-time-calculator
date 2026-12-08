/*
 * 机时计算器 · 核心计算逻辑
 * 纯函数，无 UI 依赖。浏览器里挂到 window.MT，Node 里可 require。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.MT = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULTS = {
    startTime: '',        // 'YYYY-MM-DDTHH:mm'，本地时间
    dailyHours: 24,       // 每天有效机时；24 = 连续跑
    qcInterval: 10,       // 每 N 针样品插一套 QC
    qcPinsPerSet: 2,      // 每套 QC 的针数（blank + QC 各一针 = 2）
    qcGradientMin: null,  // 中途插入的 blank+QC 单针周期（分钟）；null = 与样品梯度相同
    startupPins: 2,       // 开机 SST + QCtest 针数（稳定仪器用），按样品梯度计时
    channels: []          // [{ name, samples, gradientMin }]
  };

  function toNum(v, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function fmtDate(d) {
    if (!(d instanceof Date) || isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  // 起始时间 + 运行分钟数 → 下机时间。
  // 模型：每天从起始时刻的「时:分」开工，跑满 dailyHours 后停机，次日同一时刻续上。
  // dailyHours = 24 时退化为连续计时。
  function finishTime(startTime, runMin, dailyHours) {
    if (!startTime || !(runMin > 0)) return '';
    const d = new Date(startTime);
    if (isNaN(d.getTime())) return '';
    const perDay = Math.max(1, toNum(dailyHours, 24)) * 60;
    const fullDays = Math.floor(runMin / perDay);
    const remainder = runMin - fullDays * perDay;
    d.setDate(d.getDate() + fullDays);
    d.setMinutes(d.getMinutes() + remainder);
    return fmtDate(d);
  }

  // 算单台（单柱）仪器
  function calcChannel(ch, cfg) {
    const samples = Math.max(0, Math.floor(toNum(ch.samples, 0)));
    const gradient = Math.max(0, toNum(ch.gradientMin, 0));
    const qcGrad = cfg.qcGradientMin == null ? gradient : Math.max(0, toNum(cfg.qcGradientMin, 0));
    const interval = Math.max(1, Math.floor(toNum(cfg.qcInterval, 10)));
    const pinsPerSet = Math.max(0, Math.floor(toNum(cfg.qcPinsPerSet, 2)));

    // 开机 SST + QCtest：按样品梯度计时（与样品 LC 方法一致）
    const startupPins = samples > 0
      ? Math.max(0, Math.floor(toNum(cfg.startupPins, 2)))
      : 0;
    // 中途 QC：每 interval 针样品插一套；没有样品时全都不跑
    const qcSets = samples > 0 ? Math.ceil(samples / interval) : 0;
    const qcPins = qcSets * pinsPerSet;
    const totalPins = startupPins + samples + qcPins;
    const totalMin = startupPins * gradient + samples * gradient + qcPins * qcGrad;
    const totalHours = totalMin / 60;
    const dailyMin = Math.max(1, toNum(cfg.dailyHours, 24)) * 60;
    const days = totalMin / dailyMin;
    const daysCeil = totalMin > 0 ? Math.ceil(days) : 0;

    return {
      name: ch.name || '仪器',
      samples: samples,
      gradientMin: gradient,
      startupPins: startupPins,
      qcGradientMin: qcGrad,
      qcSets: qcSets,
      qcPins: qcPins,
      totalPins: totalPins,
      totalMin: totalMin,
      totalHours: totalHours,
      days: days,
      daysCeil: daysCeil,
      finish: finishTime(cfg.startTime, totalMin, cfg.dailyHours)
    };
  }

  // 总入口
  function compute(input) {
    const cfg = Object.assign({}, DEFAULTS, input || {});
    cfg.channels = Array.isArray(cfg.channels) ? cfg.channels : [];
    const channels = cfg.channels.map(function (ch) { return calcChannel(ch, cfg); });

    let maxMin = 0;
    let finish = '';
    channels.forEach(function (r) {
      if (r.totalMin > maxMin) {
        maxMin = r.totalMin;
        finish = r.finish;
      }
    });
    const dailyMin = Math.max(1, toNum(cfg.dailyHours, 24)) * 60;
    const projectDays = maxMin / dailyMin;

    return {
      channels: channels,
      totalMin: maxMin,
      totalHours: maxMin / 60,
      days: projectDays,
      daysCeil: maxMin > 0 ? Math.ceil(projectDays) : 0,
      finish: finish,
      config: cfg
    };
  }

  return {
    DEFAULTS: DEFAULTS,
    compute: compute,
    calcChannel: calcChannel,
    finishTime: finishTime,
    fmtDate: fmtDate
  };
});
