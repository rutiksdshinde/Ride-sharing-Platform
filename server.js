const { createApp, fail, num, text } = require('./core');
const TYPES = { bike: { base: 20, km: 7, speed: 28 }, auto: { base: 30, km: 13, speed: 22 }, cab: { base: 60, km: 18, speed: 26 } };
const DEMO_SECONDS = { accept: 4, arrive: 16, trip: 36 }; // demo captain timeline

const km = (a, b) => { const r = x => x * Math.PI / 180, d = Math.sin(r(b[0] - a[0]) / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(r(b[1] - a[1]) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(d)); };
const point = p => [num(p?.[0], 'location', -90, 90), num(p?.[1], 'location', -180, 180)];
function estimate(body) {
  const from = point(body.from), to = point(body.to), dist = Math.round(km(from, to) * 13) / 10; // road factor 1.3
  if (dist < .3) fail(400, 'Pickup and drop are too close');
  if (dist > 80) fail(400, 'Rides are limited to 80 km');
  const off = String(body.promo || '').toUpperCase() === 'GLIDE20';
  const fares = Object.fromEntries(Object.entries(TYPES).map(([k, t]) => { const f = t.base + t.km * dist; return [k, { fare: Math.round(off ? f - Math.min(f * .2, 50) : f), min: Math.ceil(dist / t.speed * 60) }]; }));
  return { from, to, dist, fares, promo: off };
}
// move demo rides forward according to the time that has passed
function tick(r, save) {
  if (!r.demo || ['completed', 'cancelled'].includes(r.status)) return r;
  const s = (Date.now() - r.time) / 1000, before = r.status;
  if (s >= DEMO_SECONDS.trip) r.status = 'completed';
  else if (s >= DEMO_SECONDS.arrive) r.status = 'ongoing';
  else if (s >= DEMO_SECONDS.accept) { r.status = 'accepted'; r.captain = 'Demo Captain'; }
  const start = [r.from[0] + .012, r.from[1] + .01];
  const lerp = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  r.pos = r.status === 'accepted' ? lerp(start, r.from, (s - DEMO_SECONDS.accept) / (DEMO_SECONDS.arrive - DEMO_SECONDS.accept))
    : r.status === 'ongoing' ? lerp(r.from, r.to, (s - DEMO_SECONDS.arrive) / (DEMO_SECONDS.trip - DEMO_SECONDS.arrive)) : r.status === 'completed' ? r.to : null;
  if (before !== r.status) save();
  return r;
}
const active = r => !['completed', 'cancelled'].includes(r.status);
const find = (ctx, id) => ctx.db.rides.find(r => r.id === +id) || fail(404, 'Ride not found');
const forCaptain = r => ({ ...r, otp: undefined });

createApp({
  dir: __dirname, port: 3003,
  users: [{ name: 'Demo Rider', email: 'rider@demo.test', password: 'demo123', role: 'user' },
    { name: 'Demo Captain Ravi', email: 'captain@demo.test', password: 'demo123', role: 'captain' },
    { name: 'Admin', email: 'admin@demo.test', password: 'admin123', role: 'admin' }],
  seed: () => ({ rides: [['bike', 82, 8, 'completed'], ['auto', 146, 9, 'completed'], ['cab', 310, 14, 'completed']].map(([type, fare, dist, status], i) => ({
    id: i + 1, user: 1, type, fare, dist, status, from: [12.9716, 77.5946], to: [12.9352, 77.6245], fromName: 'MG Road', toName: 'Koramangala', captain: 'Demo Captain Ravi', captainId: 2, rating: 5, time: Date.now() - (i + 1) * 864e5 })) }),
  routes: {
    'POST /api/estimate': ({ body }) => estimate(body),
    'POST /api/rides': ctx => {
      const u = ctx.need('user');
      if (ctx.db.rides.some(r => r.user === u.id && active(tick(r, ctx.save)))) fail(409, 'You already have a ride in progress');
      const e = estimate(ctx.body), type = ctx.body.type;
      if (!TYPES[type]) fail(400, 'Choose a vehicle');
      const ride = { id: ctx.nextId(), user: u.id, type, from: e.from, to: e.to, dist: e.dist, fare: e.fares[type].fare,
        fromName: text(ctx.body.fromName, 'Pickup', 60), toName: text(ctx.body.toName, 'Drop', 60), status: 'requested',
        otp: String(1000 + Math.floor(Math.random() * 9000)), demo: !!ctx.body.demo, time: Date.now() };
      ctx.db.rides.push(ride); return ride;
    },
    'GET /api/rides': ctx => { const u = ctx.need(); return ctx.db.rides.filter(r => r.user === u.id).map(r => tick(r, ctx.save)).reverse(); },
    'GET /api/captain': ctx => {
      const u = ctx.need('captain'), mine = ctx.db.rides.filter(r => r.captainId === u.id);
      const done = mine.filter(r => r.status === 'completed');
      return { current: mine.filter(active).map(forCaptain)[0] || null, open: ctx.db.rides.filter(r => r.status === 'requested' && !r.demo).map(forCaptain),
        trips: done.length, earnings: Math.round(done.reduce((s, r) => s + r.fare * .85, 0)) };
    },
    'POST /api/rides/:id/:action': ctx => {
      const u = ctx.need(), r = tick(find(ctx, ctx.params.id), ctx.save), a = ctx.params.action;
      if (a === 'cancel' && r.user === u.id && ['requested', 'accepted'].includes(r.status)) r.status = 'cancelled';
      else if (a === 'rate' && r.user === u.id && r.status === 'completed') r.rating = num(ctx.body.rating, 'rating', 1, 5);
      else if (a === 'accept' && u.role === 'captain' && r.status === 'requested' && !r.demo) {
        if (ctx.db.rides.some(x => x.captainId === u.id && active(x))) fail(409, 'Finish your current ride first');
        Object.assign(r, { status: 'accepted', captain: u.name, captainId: u.id });
      } else if (a === 'start' && r.captainId === u.id && r.status === 'accepted') {
        if (String(ctx.body.otp) !== r.otp) fail(400, 'Wrong OTP');
        r.status = 'ongoing';
      } else if (a === 'complete' && r.captainId === u.id && r.status === 'ongoing') r.status = 'completed';
      else fail(400, 'That action is not possible now');
      return {};
    },
    'GET /api/admin': ctx => {
      ctx.need('admin'); const rides = ctx.db.rides.map(r => tick(r, ctx.save));
      return { rides: rides.slice(-40).reverse(), total: rides.length, done: rides.filter(r => r.status === 'completed').length,
        revenue: Math.round(rides.filter(r => r.status === 'completed').reduce((s, r) => s + r.fare * .15, 0)), users: ctx.db.users.length };
    },
  },
});
