const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const {spawnSync} = require('node:child_process');
const result = spawnSync(process.env.PYTHON || 'python', ['tests/card_fixture.py'], {encoding:'utf8'});
assert.equal(result.status, 0, result.stderr);
const days = JSON.parse(result.stdout);
let Card;
vm.runInNewContext(fs.readFileSync('rdn-tehnika-card.js', 'utf8'), {
  HTMLElement:class {}, customElements:{get(){}, define(tag, cls){Card=cls;}},
  window:{}, Intl, Date, Number, JSON, console,
});
function card(today, tomorrow, state='3.78') {
  return Object.assign(Object.create(Card.prototype), {
    config:{entity:'sensor.rdn_prices'}, tab:0,
    state:{state, attributes:{today, tomorrow}},
  });
}
test('accepts backend 23/24/25-hour Kyiv days', () => {
  for (const [day, data] of Object.entries(days)) {
    const c = card(data);
    const read = c.read(Date.parse(day+'T12:00:00+02:00'));
    assert.equal(read.msg, undefined, day);
    assert.equal(read.rows.length, data.prices.length);
  }
});
test('unknown current price does not hide tomorrow or day errors', () => {
  const error = {date:'2026-12-06',status:'error',prices:[]};
  const c = card(error, days['2026-12-07'], 'unknown');
  assert.match(c.read(Date.parse('2026-12-06T12:00:00+02:00')).msg, /Не вдалося/);
  c.tab=1;
  assert.equal(c.read(Date.parse('2026-12-06T12:00:00+02:00')).rows.length, 24);
});
test('unpublished, fetch error, stale date and missing entity remain distinct', () => {
  const now = Date.parse('2026-12-06T12:00:00+02:00');
  const unpublished = card({date:'2026-12-06',status:'not_published',prices:[]}, null, 'unknown');
  assert.match(unpublished.read(now).msg, /ще не опубліковані/);
  const error = card({date:'2026-12-06',status:'error',prices:[]}, null, 'unknown');
  assert.match(error.read(now).msg, /Не вдалося/);
  const stale = card(days['2026-12-07']);
  assert.match(stale.read(now).msg, /Немає актуальних/);
  error.state = undefined;
  assert.match(error.read(now).msg, /недоступне/);
});
test('missing price is rejected; actual zero and negative price survive', () => {
  const data = structuredClone(days['2026-12-06']);
  const c = card(data);
  const now=Date.parse('2026-12-06T12:00:00+02:00');
  data.prices[0].price=0; data.prices[1].price=-1;
  assert.equal(c.read(now).rows[0].price,0);
  assert.equal(c.read(now).rows[1].price,-1);
  data.prices[0].price=null;
  assert.match(c.read(now).msg,/неповний або некоректний/);
});
test('fall repeated hour is distinguished in labels', () => {
  const c=card(days['2026-10-25']);
  const rows=c.read(Date.parse('2026-10-25T12:00:00+02:00')).rows;
  assert.match(c.interval(rows[3], rows), /GMT\+3/);
  assert.match(c.interval(rows[4], rows), /GMT\+2/);
  assert.notEqual(c.interval(rows[3], rows), c.interval(rows[4], rows));
});
test('accepts real OREE XLS prices after backend normalization for today and tomorrow',()=>{
  const live=JSON.parse(fs.readFileSync('tests/fixtures/live-contract.json','utf8'));
  const c=card(live.today,live.tomorrow);
  const now=Date.parse('2026-12-06T12:00:00+02:00');
  let read=c.read(now);assert.equal(read.rows.length,24);assert.equal(read.rows[0].price,10);
  c.tab=1;read=c.read(now);assert.equal(read.rows.length,24);assert.equal(read.rows[0].price,14.97786);
});
