/* 基线测试：node --test test_calc.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const MT = require('./calc.js');

function close(a, b, eps = 1e-9) {
  assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
}

test('单台：100 样品、10min 梯度、每10针一套QC、开机2针SST+QCtest', () => {
  const r = MT.compute({
    startTime: '2026-12-05T08:00',
    dailyHours: 24,
    qcInterval: 10,
    qcPinsPerSet: 2,
    startupPins: 2,
    channels: [{ name: 'HL6000-C18', samples: 100, gradientMin: 10 }]
  });
  const c = r.channels[0];
  assert.equal(c.startupPins, 2);
  assert.equal(c.qcSets, 10);           // ceil(100/10)，开机针不再算进 QC 套
  assert.equal(c.qcPins, 20);
  assert.equal(c.totalPins, 122);       // 2 + 100 + 20
  close(c.totalMin, 1220);              // 2*10 + 100*10 + 20*10
  close(c.totalHours, 1220 / 60);
  assert.equal(c.daysCeil, 1);
  assert.equal(c.finish, '2026-12-06 04:20');
});

test('不开机针 + 不整除的间隔', () => {
  const r = MT.compute({
    startTime: '2026-12-05T08:00',
    dailyHours: 24,
    qcInterval: 8,
    qcPinsPerSet: 2,
    startupPins: 0,
    channels: [{ name: 'A', samples: 20, gradientMin: 12 }]
  });
  const c = r.channels[0];
  assert.equal(c.startupPins, 0);
  assert.equal(c.qcSets, 3);
  assert.equal(c.qcPins, 6);
  assert.equal(c.totalPins, 26);
  close(c.totalMin, 312);
  assert.equal(c.finish, '2026-12-05 13:12');
});

test('双柱双仪器：开机针按各自样品梯度算，总下机时间取较晚者', () => {
  const r = MT.compute({
    startTime: '2026-12-05T08:00',
    dailyHours: 24,
    qcInterval: 10,
    qcPinsPerSet: 2,
    startupPins: 2,
    channels: [
      { name: 'C18-1 / 仪器1', samples: 40, gradientMin: 8 },
      { name: 'C18-2 / 仪器2', samples: 60, gradientMin: 15 }
    ]
  });
  assert.equal(r.channels.length, 2);
  assert.equal(r.channels[0].startupPins, 2);
  assert.equal(r.channels[0].totalMin, 400);
  assert.equal(r.channels[1].totalMin, 1110);
  assert.equal(r.finish, r.channels[1].finish);
  assert.equal(r.channels[0].finish, '2026-12-05 14:40');
  assert.equal(r.channels[1].finish, '2026-12-06 02:30');
  assert.equal(r.totalMin, 1110);
});

test('总下机时间取最慢那台：开机针多时可能反转', () => {
  const r = MT.compute({
    startTime: '2026-12-05T08:00',
    dailyHours: 24,
    qcInterval: 100,
    qcPinsPerSet: 2,
    startupPins: 4,
    channels: [
      { name: '慢梯度', samples: 10, gradientMin: 30 },
      { name: '快梯度', samples: 10, gradientMin: 5 }
    ]
  });
  assert.ok(r.channels[0].totalMin > r.channels[1].totalMin);
  assert.equal(r.finish, r.channels[0].finish);
});

test('每天只跑12小时：跨天按工作时段续跑', () => {
  const r = MT.compute({
    startTime: '2026-12-05T08:00',
    dailyHours: 12,
    qcInterval: 100,
    qcPinsPerSet: 2,
    startupPins: 0,
    channels: [{ name: 'A', samples: 100, gradientMin: 10 }]
  });
  const c = r.channels[0];
  close(c.totalMin, 1020);
  assert.equal(c.daysCeil, 2);
  assert.equal(c.finish, '2026-12-06 13:00');
});

test('QC 使用不同梯度时长，开机针仍按样品梯度', () => {
  const r = MT.compute({
    startTime: '2026-12-05T08:00',
    dailyHours: 24,
    qcInterval: 10,
    qcPinsPerSet: 2,
    qcGradientMin: 5,
    startupPins: 2,
    channels: [{ name: 'A', samples: 10, gradientMin: 20 }]
  });
  const c = r.channels[0];
  assert.equal(c.qcSets, 1);
  // 开机2针@20min + 样品10针@20min + QC2针@5min = 250
  close(c.totalMin, 2 * 20 + 10 * 20 + 2 * 5);
  assert.equal(c.totalPins, 14);
});

test('0 样品不产生任何针（含开机针）', () => {
  const r = MT.compute({
    qcInterval: 10, startupPins: 2,
    channels: [{ name: '空', samples: 0, gradientMin: 10 }]
  });
  const c = r.channels[0];
  assert.equal(c.startupPins, 0);
  assert.equal(c.qcSets, 0);
  assert.equal(c.totalMin, 0);
  assert.equal(c.daysCeil, 0);
  assert.equal(c.finish, '');
});

test('finishTime: 12h/天，1000min → 第2天12:40', () => {
  assert.equal(MT.finishTime('2026-12-05T08:00', 1000, 12), '2026-12-06 12:40');
});
