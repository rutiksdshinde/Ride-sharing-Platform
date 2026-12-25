const PLACES = { 'MG Road': [12.9756, 77.6066], Koramangala: [12.9352, 77.6245], Indiranagar: [12.9719, 77.6412], 'Majestic Bus Stand': [12.9767, 77.5713], 'Whitefield': [12.9698, 77.75], 'Electronic City': [12.8452, 77.6602], Jayanagar: [12.925, 77.5938], Hebbal: [13.0358, 77.597] };
const ICON = { bike: '🏍️', auto: '🛺', cab: '🚕' };
let timer, map, layer, car, pick = {}, est;
const pin = (p, i, cls = '') => L.marker(p, { icon: L.divIcon({ html: i, className: 'car ' + cls, iconSize: [34, 34] }) });
const poll = (fn, v) => { clearInterval(timer); timer = setInterval(() => v.isConnected ? fn() : clearInterval(timer), 1500); };
function makeMap() {
  map = L.map($('#map')).setView([12.9716, 77.5946], 12); map.getContainer().classList.add('osm');
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors' }).addTo(map);
  layer = L.layerGroup().addTo(map); car = null; setTimeout(() => map.invalidateSize(), 50);
}
function drawTrip() {
  layer.clearLayers(); car = null;
  for (const [k, i] of [['from', '🟢'], ['to', '🏁']]) if (pick[k]) pin(pick[k], i).addTo(layer);
  if (pick.from && pick.to) map.fitBounds(L.polyline([pick.from, pick.to], { dashArray: '8', color: '#f08c00' }).addTo(layer).getBounds(), { padding: [60, 60] });
}

async function booking(v) {
  v.innerHTML = `<section class="hero"><h1>Beat the traffic.<br><span class="grad">Glide across town.</span></h1><p>Bike, auto or cab in a few taps. Try promo code GLIDE20.</p><span class="float">🛵</span></section>
    <div class="split" style="margin-top:16px"><div class="card" id="panel"></div><div class="map" id="map"></div></div>`;
  makeMap(); pick = {}; est = null;
  const rides = me?.role === 'user' ? await api('rides') : [];
  const live = rides.find(r => !['completed', 'cancelled'].includes(r.status));
  if (live) return track(v, live.id);
  const panel = $('#panel');
  const opts = Object.keys(PLACES).map(p => `<option>${p}</option>`).join('');
  panel.innerHTML = `<div class="form"><h3>Where to?</h3><select id="from"><option value="">Pickup (or click the map)</option>${opts}</select><select id="to"><option value="">Drop (or click the map)</option>${opts}</select>
    <input id="promo" placeholder="Promo code"><label><input type="checkbox" id="demo" checked> Demo captain (rides run automatically)</label><div id="fares" class="form"></div></div>`;
  const names = {};
  const quote = async () => {
    drawTrip(); if (!pick.from || !pick.to) return;
    est = await api('estimate', { ...pick, promo: $('#promo').value });
    $('#fares').innerHTML = `<p class="muted">${est.dist} km (approximate)${est.promo ? ' · promo applied' : ''}</p><div class="veh">${Object.entries(est.fares).map(([k, f], i) => `<label><input type="radio" name="veh" value="${k}" ${i ? '' : 'checked'}><b>${ICON[k]}</b>${rs(f.fare)}<br><span class="muted">${f.min} min</span></label>`).join('')}</div><button class="btn" id="book">Book ride</button>`;
    $('#book').onclick = async () => {
      if (mustSignIn()) return;
      if (me.role !== 'user') return toast('Sign in as a rider to book');
      await api('rides', { ...pick, fromName: names.from, toName: names.to, promo: $('#promo').value, demo: $('#demo').checked, type: $('[name=veh]:checked').value });
      refresh();
    };
  };
  for (const k of ['from', 'to']) $('#' + k).onchange = e => { pick[k] = PLACES[e.target.value]; names[k] = e.target.value; quote(); };
  $('#promo').onchange = quote;
  map.on('click', e => {
    const k = !pick.from ? 'from' : 'to'; pick[k] = [e.latlng.lat, e.latlng.lng]; names[k] = 'Pinned location';
    $('#' + k).options[0].textContent = '📍 Pinned location'; $('#' + k).value = ''; quote();
  });
}

function track(v, id) {
  let last = '';
  const update = async () => {
    const r = (await api('rides')).find(x => x.id === id); if (!r || !v.isConnected) return;
    if (r.status !== last) {
      last = r.status; pick = { from: r.from, to: r.to }; drawTrip();
      const title = { requested: 'Finding your captain…', accepted: 'Captain is on the way', ongoing: 'Enjoy your ride', completed: 'You have arrived!', cancelled: 'Ride cancelled' }[r.status];
      $('#panel').innerHTML = `<div class="form" style="text-align:center"><div class="pulse">${ICON[r.type]}</div><h3>${title}</h3><p>${esc(r.fromName)} → ${esc(r.toName)}<br><b>${rs(r.fare)}</b> · ${r.dist} km</p>
        ${r.captain ? `<p>${esc(r.captain)}</p>` : ''}${['requested', 'accepted'].includes(r.status) ? `<p class="muted">Share this OTP with your captain</p><div class="otp">${esc(r.otp)}</div><button class="btn ghost" id="cancel">Cancel ride</button>` : ''}
        ${r.status === 'ongoing' ? '<button class="btn ghost" id="sos">🆘 SOS (demo)</button>' : ''}
        ${r.status === 'completed' ? '<p>Rate your captain</p><div class="row" style="justify-content:center">' + [1, 2, 3, 4, 5].map(n => `<button class="btn small" data-rate="${n}">${n}★</button>`).join('') + '</div>' : ''}
        ${['completed', 'cancelled'].includes(r.status) ? '<button class="btn" id="again">Book another</button>' : ''}</div>`;
      if ($('#cancel')) $('#cancel').onclick = async () => { await api(`rides/${id}/cancel`, {}); update(); };
      if ($('#sos')) $('#sos').onclick = () => toast('Demo only. In a real emergency call 112.');
      if ($('#again')) $('#again').onclick = refresh;
      $$('[data-rate]').forEach(b => b.onclick = async () => { await api(`rides/${id}/rate`, { rating: +b.dataset.rate }); toast('Thanks for rating!'); });
      if (r.status === 'completed') confetti();
      if (['completed', 'cancelled'].includes(r.status)) clearInterval(timer);
    }
    if (r.pos) { if (car) car.setLatLng(r.pos); else car = pin(r.pos, ICON[r.type]).addTo(layer); }
  };
  update(); poll(update, v);
}

startApp({ name: 'GlideGo', icon: '🛵', demo: 'Rider: rider@demo.test / demo123<br>Captain: captain@demo.test / demo123<br>Admin: admin@demo.test / admin123', pages: {
  book: { label: 'Book', render: booking },
  history: { label: 'My rides', async render(v) {
    if (!me) { v.innerHTML = '<div class="card">Sign in to see your rides.</div>'; return; }
    const rides = await api('rides');
    v.innerHTML = `<h1>My <span class="grad">rides</span></h1><div class="grid">${rides.map(r => `<div class="card hover reveal"><div class="row between"><b>${ICON[r.type]} ${rs(r.fare)}</b><span class="tag ${r.status === 'completed' ? 'ok' : ''}">${r.status}</span></div><p>${esc(r.fromName)} → ${esc(r.toName)}</p><p class="muted">${new Date(r.time).toLocaleString()} ${r.rating ? '· ' + r.rating + '★' : ''}</p></div>`).join('') || '<p>No rides yet.</p>'}</div>`;
  } },
  captain: { label: 'Captain', role: 'captain', render(v) {
    let last = '';
    const update = async () => {
      const d = await api('captain'), key = JSON.stringify(d); if (key === last || !v.isConnected) return; last = key;
      const c = d.current;
      v.innerHTML = `<h1>Captain <span class="grad">dashboard</span></h1><div class="stats"><div class="card"><b>${d.trips}</b>trips</div><div class="card"><b>${rs(d.earnings)}</b>earnings</div></div>
        ${c ? `<div class="card form"><h3>Current ride: ${esc(c.fromName)} → ${esc(c.toName)} · ${rs(c.fare)}</h3><span class="tag">${c.status}</span>
          ${c.status === 'accepted' ? '<input id="otp" inputmode="numeric" maxlength="4" placeholder="OTP from rider"><button class="btn" data-do="start">Start ride</button>' : '<button class="btn" data-do="complete">Complete ride</button>'}</div>`
        : `<h2>Ride requests</h2><div class="grid">${d.open.map(r => `<div class="card"><h3>${ICON[r.type]} ${rs(r.fare)}</h3><p>${esc(r.fromName)} → ${esc(r.toName)}</p><button class="btn" data-do="accept" data-id="${r.id}">Accept</button></div>`).join('') || '<p class="muted">Waiting for requests. Book one as a rider with "Demo captain" unticked, using a second browser or a private window.</p>'}</div>`}`;
      $$('[data-do]', v).forEach(b => b.onclick = async () => { await api(`rides/${b.dataset.id || c.id}/${b.dataset.do}`, { otp: $('#otp')?.value }); last = ''; update(); });
    };
    update(); poll(update, v);
  } },
  admin: { label: 'Admin', role: 'admin', async render(v) {
    const d = await api('admin');
    v.innerHTML = `<h1>Admin</h1><div class="stats"><div class="card"><b data-count="${d.total}">0</b>rides</div><div class="card"><b data-count="${d.done}">0</b>completed</div><div class="card"><b>${rs(d.revenue)}</b>commission</div><div class="card"><b data-count="${d.users}">0</b>users</div></div>
      <div class="card scroll"><table><tr><th>#</th><th>Route</th><th>Type</th><th>Fare</th><th>Status</th></tr>${d.rides.map(r => `<tr><td>${r.id}</td><td>${esc(r.fromName)} → ${esc(r.toName)}</td><td>${r.type}</td><td>${rs(r.fare)}</td><td>${r.status}</td></tr>`).join('')}</table></div>`;
  } },
} });
