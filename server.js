const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const SAVE_FILE = path.join(__dirname, 'world_state.json');
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_KEY || '';

const REAL_SECONDS_PER_GAME_DAY_X1 = 9000; // 2.5 real hours = 1 game day
const GAME_SECONDS_PER_DAY = 86400;
const TIME_SCALE_X1 = GAME_SECONDS_PER_DAY / REAL_SECONDS_PER_GAME_DAY_X1;
const DAYS_PER_SEASON = 3;
const SEASONS = [
  { id: 'spring', name: 'Весна', icon: '🌸', ground: 0x3b6335, tree: 0x3f8f3f, skyDay: 0x7ec8e3, tempBase: 15 },
  { id: 'summer', name: 'Лето',  icon: '☀️', ground: 0x3a6e2f, tree: 0x2a782f, skyDay: 0x67b7e1, tempBase: 28 },
  { id: 'autumn', name: 'Осень', icon: '🍂', ground: 0x6b5c34, tree: 0xc26520, skyDay: 0x99aabb, tempBase: 9  },
  { id: 'winter', name: 'Зима',  icon: '❄️', ground: 0xd0e2f2, tree: 0x8aa0b5, skyDay: 0xbac8d6, tempBase: -7 }
];

const FIRST_M = ['Александр', 'Дмитрий', 'Максим', 'Артем', 'Иван', 'Кирилл', 'Егор', 'Никита', 'Андрей', 'Михаил', 'Роман', 'Денис', 'Тимур', 'Павел', 'Виктор', 'Сергей'];
const FIRST_F = ['Анна', 'Мария', 'Елена', 'Дарья', 'Алина', 'Ксения', 'Полина', 'Виктория', 'Ольга', 'София', 'Екатерина', 'Наталья', 'Вера', 'Юлия', 'Татьяна', 'Ирина'];
const LAST_N = ['Смирнов', 'Иванов', 'Кузнецов', 'Соколов', 'Попов', 'Лебедев', 'Козлов', 'Новиков', 'Морозов', 'Петров', 'Волков', 'Соловьев', 'Васильев', 'Зайцев', 'Павлов'];

const rand = (min, max) => min + Math.random() * (max - min);
const clamp = (v, min = 0, max = 100) => Math.max(min, Math.min(max, v));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// Strict block centers: -48, -24, 0, 24, 48. Roads are at -36, -12, 12, 36 (width 5.6 + sidewalks = 7.2).
// Every building stays strictly inside its block (max w/d = 14) so ZERO buildings touch any road!
const BUILDINGS = [
  { id: 1,  type: 'park',     name: 'Центральный парк',     label: '🌴 Парк',          x: 0,   z: 0,   w: 14, d: 14, h: 0.35, color: 0x2e7d32, style: 'park' },
  { id: 2,  type: 'police',   name: 'Полицейский участок',  label: '🚓 Полиция',       x: -24, z: 0,   w: 11, d: 10, h: 9,    color: 0x2b4c7e, style: 'civic' },
  { id: 3,  type: 'hospital', name: 'Городская больница',   label: '🏥 Больница',      x: 24,  z: 0,   w: 12, d: 10, h: 11,   color: 0xdce4ee, style: 'civic' },
  { id: 4,  type: 'school',   name: 'Школа',                label: '🏫 Школа',         x: 0,   z: -24, w: 12, d: 10, h: 7.5,  color: 0xc97b36, style: 'brick' },
  { id: 5,  type: 'cafe',     name: 'Кафе «Vice»',          label: '☕ Кафе «Vice»',   x: -24, z: 24,  w: 10, d: 9,  h: 5.5,  color: 0xec4899, style: 'neon' },
  { id: 6,  type: 'shop',     name: 'Супермаркет 24/7',     label: '🛒 Магазин 24/7',  x: 24,  z: -24, w: 11, d: 9,  h: 6,    color: 0x0284c7, style: 'neon' },
  { id: 7,  type: 'office',   name: 'Бизнес-центр',         label: '🏢 Бизнес-центр',  x: 0,   z: 24,  w: 11, d: 10, h: 20,   color: 0x3b4d63, style: 'glass' },
  { id: 8,  type: 'factory',  name: 'Завод',                label: '🏭 Завод',         x: 24,  z: 24,  w: 12, d: 11, h: 10,   color: 0x57534e, style: 'industrial' },
  { id: 9,  type: 'alley',    name: 'Темный переулок',      label: '🌑 Переулок',      x: -24, z: -24, w: 10, d: 10, h: 0.2,  color: 0x1e293b, style: 'alley' },
  { id: 10, type: 'home',     name: 'ЖК «Северный»',        label: '🏠 ЖК «Северный»', x: -48, z: -24, w: 10, d: 10, h: 14,   color: 0x7c8594, style: 'glass' },
  { id: 11, type: 'home',     name: 'Дом на Набережной',    label: '🏠 Набережная',    x: -48, z: 0,   w: 10, d: 10, h: 10,   color: 0xa16e54, style: 'brick' },
  { id: 12, type: 'home',     name: 'Таунхаус Запад',       label: '🏠 Таунхаус',      x: -48, z: 24,  w: 10, d: 10, h: 7.5,  color: 0xd4a373, style: 'stucco' },
  { id: 13, type: 'home',     name: 'ЖК «Рассвет»',         label: '🏠 ЖК «Рассвет»',  x: 0,   z: -48, w: 10, d: 10, h: 16,   color: 0x475569, style: 'glass' },
  { id: 14, type: 'home',     name: 'Виллы Восток',         label: '🏠 Виллы',         x: 24,  z: -48, w: 10, d: 10, h: 6.5,  color: 0xe2c799, style: 'stucco' },
  { id: 15, type: 'home',     name: 'ЖК «Парковый»',        label: '🏠 ЖК «Парковый»', x: 48,  z: 0,   w: 10, d: 10, h: 17,   color: 0x4b5563, style: 'glass' },
  { id: 16, type: 'home',     name: 'ЖК «Горизонт»',        label: '🏠 ЖК «Горизонт»', x: 0,   z: 48,  w: 10, d: 10, h: 18,   color: 0x334155, style: 'glass' },
  { id: 17, type: 'home',     name: 'Рабочий квартал',      label: '🏠 Рабочий кв-л',  x: 48,  z: 24,  w: 10, d: 10, h: 8.5,  color: 0x78716c, style: 'brick' },
  { id: 18, type: 'home',     name: 'Общежитие №1',         label: '🏠 Общежитие',     x: -24, z: -48, w: 10, d: 10, h: 9,    color: 0x6b7280, style: 'brick' },
  { id: 19, type: 'home',     name: 'Южный квартал',        label: '🏠 Южный кв-л',    x: -24, z: 48,  w: 10, d: 10, h: 11,   color: 0x64748b, style: 'concrete' },
  { id: 20, type: 'home',     name: 'Восточный дом',        label: '🏠 Восточный дом', x: 48,  z: -24, w: 10, d: 10, h: 12,   color: 0x8b5e4b, style: 'brick' }
];

let world = null;
let lastDayChecked = 0;
let pendingFX = [];

function createCitizen(opts = {}) {
  const gender = opts.gender || (Math.random() < 0.5 ? 'M' : 'F');
  const first = pick(gender === 'M' ? FIRST_M : FIRST_F);
  const baseLast = opts.lastName || pick(LAST_N);
  const last = gender === 'F' && !baseLast.endsWith('а') ? baseLast + 'а' : baseLast;
  const homes = BUILDINGS.filter(b => b.type === 'home');
  const home = opts.homeId ? BUILDINGS.find(b => b.id === opts.homeId) : pick(homes);
  const age = opts.age !== undefined ? opts.age : Math.floor(rand(18, 56));

  let kindness = opts.kindness ?? clamp(rand(15, 95));
  let lawfulness = opts.lawfulness ?? clamp(rand(15, 95));
  let trust = opts.trust ?? clamp(rand(25, 90));
  if (opts.age === undefined) {
    const r = Math.random();
    if (r < 0.14) { lawfulness = rand(5, 30); kindness = rand(10, 45); trust = rand(10, 40); }
    else if (r < 0.28) { kindness = rand(78, 99); lawfulness = rand(70, 98); trust = rand(65, 95); }
    else if (r < 0.40) { lawfulness = rand(80, 99); }
  }

  const c = {
    id: world.nextId++,
    name: `${first} ${last}`,
    gender, age,
    homeId: home.id, workId: null, role: 'worker',
    money: opts.money ?? Math.floor(rand(200, 1500)),
    x: home.x + rand(-2.5, 2.5), z: home.z + rand(-2.5, 2.5),
    waypoints: [],
    facing: rand(0, Math.PI * 2),
    posture: 'stand', // 'stand' | 'sit' | 'sleep'
    state: 'idle', pendingState: 'idle', stateTimer: 0, jailTimer: 0, cooldown: 0,
    hunger: rand(70, 100), energy: rand(70, 100), health: rand(80, 100),
    kindness, lawfulness, trust, stress: rand(5, 35),
    partnerId: null, childrenIds: [], friends: [], enemies: [],
    actionText: 'Осваивается в городе',
    shortBadge: '🚶 Гуляет',
    thought: 'Интересно, как сложится сегодняшний день?',
    memories: [opts.birthMemory || 'Переехал(а) в город.'],
    color: 0x0284c7,
    hairColor: pick([0x1c1917, 0x451a03, 0xa16207, 0x7c2d12, 0xd6d3d1])
  };
  assignRole(c, true);
  return c;
}

function assignRole(c, initial = false) {
  if (c.age < 18) { c.role = 'child'; c.workId = 4; c.color = 0xf59e0b; return; }
  if (c.age >= 65) { c.role = 'retired'; c.workId = null; c.color = 0x94a3b8; return; }
  if (c.lawfulness < 32 && c.money < 900) { c.role = 'criminal'; c.workId = null; c.color = 0xe11d48; return; }
  if (c.kindness > 76 && c.money > 900) {
    c.role = 'philanthropist'; c.workId = 7;
    if (initial) c.money = Math.floor(rand(2200, 5000));
    c.color = 0x10b981; return;
  }
  const cops = world.citizens.filter(x => x.role === 'police').length;
  if (c.lawfulness > 75 && cops < 8) { c.role = 'police'; c.workId = 2; c.color = 0x2563eb; return; }
  const work = pick(BUILDINGS.filter(b => ['office', 'factory', 'cafe', 'shop', 'hospital', 'school'].includes(b.type)));
  c.workId = work.id;
  c.role = work.type === 'hospital' ? 'doctor' : work.type === 'school' ? 'teacher' : 'worker';
  c.color = c.role === 'doctor' ? 0xf8fafc : (c.kindness > 72 ? 0x14b8a6 : 0x0284c7);
}

function initWorld() {
  world = {
    speed: 1,
    totalGameSeconds: 15 * 3600,
    lastRealTimestamp: Date.now(),
    weather: 'clear',
    weatherTimer: 1800,
    nextId: 1,
    stats: { crimes: 0, arrests: 0, charity: 0, births: 0, deaths: 0 },
    buildings: BUILDINGS,
    citizens: [],
    chronicle: []
  };
  for (let i = 0; i < 74; i++) world.citizens.push(createCitizen());
  for (let i = 0; i < 6; i++) {
    const adults = world.citizens.filter(c => c.age >= 24 && c.age <= 45 && !c.partnerId);
    if (adults.length >= 2) {
      const a = adults[0], b = adults[1];
      a.partnerId = b.id; b.partnerId = a.id; b.homeId = a.homeId;
      const child = createCitizen({
        age: Math.floor(rand(5, 15)), homeId: a.homeId,
        lastName: a.name.split(' ')[1], money: 20,
        birthMemory: `Вырос(ла) в семье ${a.name} и ${b.name}.`
      });
      a.childrenIds.push(child.id); b.childrenIds.push(child.id);
      world.citizens.push(child);
    }
  }
  addChronicle('Город ожил. 80 жителей начинают автономную жизнь.', 'info');
  lastDayChecked = Math.floor(world.totalGameSeconds / GAME_SECONDS_PER_DAY);
}

function getCalendar() {
  const totalDays = Math.floor(world.totalGameSeconds / GAME_SECONDS_PER_DAY);
  const sec = world.totalGameSeconds % GAME_SECONDS_PER_DAY;
  const totalSeasonIdx = Math.floor(totalDays / DAYS_PER_SEASON);
  return {
    totalDays,
    year: Math.floor(totalSeasonIdx / 4) + 1,
    season: SEASONS[totalSeasonIdx % 4],
    day: (totalDays % DAYS_PER_SEASON) + 1,
    hour: Math.floor(sec / 3600),
    minute: Math.floor((sec % 3600) / 60),
    dayFrac: sec / GAME_SECONDS_PER_DAY
  };
}

function addChronicle(text, type = 'info') {
  const cal = getCalendar();
  world.chronicle.unshift({
    time: `Г${cal.year} ${cal.season.icon} Д${cal.day} ${String(cal.hour).padStart(2, '0')}:${String(cal.minute).padStart(2, '0')}`,
    text, type
  });
  if (world.chronicle.length > 60) world.chronicle.pop();
}

function addMemory(c, text) {
  c.memories.unshift(text);
  if (c.memories.length > 14) c.memories.pop();
}

// Sidewalk-aligned Manhattan pathfinding so citizens walk along streets/sidewalks instead of cutting through walls
function snapSidewalk(val) {
  const roads = [-36, -12, 12, 36];
  let best = roads[0], bestD = 999;
  for (const r of roads) {
    if (Math.abs(val - r) < bestD) { bestD = Math.abs(val - r); best = r; }
  }
  return best + (val > best ? 3.3 : -3.3);
}

function sendTo(c, b, nextState, actionText, shortBadge, thought) {
  if (!b) return;
  let destX = b.x + rand(-2.8, 2.8);
  let destZ = b.z + rand(-2.8, 2.8);
  if (nextState === 'resting' && b.type === 'home') { destX = b.x - 2.2; destZ = b.z - 2.0; }
  else if (nextState === 'working' && (b.type === 'office' || b.type === 'school')) { destX = b.x + rand(-2.2, 2.2); destZ = b.z + rand(-1.5, 1.5); }

  const swX1 = snapSidewalk(c.x), swZ1 = snapSidewalk(c.z);
  const swX2 = snapSidewalk(destX), swZ2 = snapSidewalk(destZ);
  c.waypoints = [
    { x: swX1, z: swZ1 },
    { x: swX2, z: swZ1 },
    { x: swX2, z: swZ2 },
    { x: destX, z: destZ }
  ];
  c.posture = 'stand';
  c.state = 'moving';
  c.pendingState = nextState;
  c.actionText = actionText;
  c.shortBadge = shortBadge;
  if (thought) c.thought = thought;
}

function stepWorld(realDt) {
  if (world.speed === 0) return;
  const gameDt = realDt * world.speed * TIME_SCALE_X1;
  world.totalGameSeconds += gameDt;
  world.lastRealTimestamp = Date.now();
  const cal = getCalendar();

  world.weatherTimer -= gameDt;
  if (world.weatherTimer <= 0) {
    world.weatherTimer = rand(3600, 14400);
    const r = Math.random();
    if (cal.season.id === 'winter') world.weather = r < 0.55 ? 'snow' : 'clear';
    else if (cal.season.id === 'autumn' || cal.season.id === 'spring') world.weather = r < 0.35 ? 'rain' : 'clear';
    else world.weather = r < 0.15 ? 'rain' : 'clear';
  }

  if (cal.totalDays !== lastDayChecked) {
    lastDayChecked = cal.totalDays;
    handleNewDay(cal);
  }

  const isWinter = cal.season.id === 'winter';
  const isNight = cal.hour >= 22 || cal.hour < 6;
  const isWork = cal.hour >= 9 && cal.hour < 17;

  for (const c of world.citizens) {
    c.hunger = clamp(c.hunger - gameDt * 0.0018);
    c.energy = clamp(c.energy - gameDt * (c.state === 'resting' ? -0.0055 : 0.0014));
    if (c.cooldown > 0) c.cooldown -= gameDt;
    if (isWinter && c.state !== 'resting' && Math.random() < 0.00015 * gameDt) {
      c.health = clamp(c.health - 6); c.stress = clamp(c.stress + 4);
    } else if (c.state === 'resting') {
      c.health = clamp(c.health + gameDt * 0.0008);
    }

    if (c.state === 'jailed') {
      c.jailTimer -= gameDt;
      c.posture = 'sit';
      if (c.jailTimer <= 0) {
        c.state = 'idle'; c.posture = 'stand'; c.actionText = 'Вышел(ла) из участка'; c.shortBadge = '🔓 Свобода';
        if (Math.random() < 0.45) { c.lawfulness = clamp(c.lawfulness + 18); c.thought = 'Пора менять жизнь.'; addMemory(c, 'Отсидел(а) срок и решил(а) исправиться.'); }
        else { c.trust = clamp(c.trust - 12); c.stress = clamp(c.stress + 10); c.thought = 'В следующий раз буду осторожнее.'; addMemory(c, 'Вышел(а) из-под ареста с обидой.'); }
        assignRole(c);
      }
      continue;
    }

    if (c.state === 'moving' && c.waypoints && c.waypoints.length > 0) {
      const wp = c.waypoints[0];
      const dx = wp.x - c.x, dz = wp.z - c.z, dist = Math.hypot(dx, dz);
      const step = (c.role === 'police' ? 5.0 : c.age >= 65 ? 2.5 : 3.8) * (gameDt / 9.6);
      if (dist > 0.01) c.facing = Math.atan2(dx, dz);
      if (dist <= step || dist < 0.45) {
        c.x = wp.x; c.z = wp.z;
        c.waypoints.shift();
        if (c.waypoints.length === 0) {
          c.state = c.pendingState;
          c.stateTimer = rand(1800, 5400);
          if (c.state === 'resting') { c.actionText = 'Спит / отдыхает дома'; c.shortBadge = '😴 Дома'; c.posture = 'sleep'; }
          else if (c.state === 'working') { c.actionText = c.role === 'child' ? 'Учится за партой' : 'Работает в помещении'; c.shortBadge = c.role === 'child' ? '📚 Учится' : '💼 Работает'; c.posture = 'sit'; }
          else if (c.state === 'shopping') { c.money = Math.max(0, c.money - 25); c.hunger = 100; c.actionText = 'Обедает в кафе'; c.shortBadge = '☕ Ест'; c.posture = 'sit'; }
          else if (c.state === 'socializing') { c.stress = clamp(c.stress - 12); c.actionText = 'Отдыхает в городе'; c.shortBadge = '🚶 Отдыхает'; c.posture = 'stand'; }
          else if (c.state === 'patrol') { c.actionText = 'Патрулирует район'; c.shortBadge = '🚔 Патруль'; c.posture = 'stand'; }
          else if (c.state === 'prowl') { c.actionText = 'Высматривает цель'; c.shortBadge = '🕵️ Охота'; c.posture = 'stand'; }
        }
      } else {
        c.x += (dx / dist) * step; c.z += (dz / dist) * step;
      }
      continue;
    }

    if (c.stateTimer > 0) {
      c.stateTimer -= gameDt;
      if (c.state === 'working') c.money += gameDt * (c.role === 'philanthropist' ? 0.045 : 0.025);
      if (c.state === 'patrol' && c.cooldown <= 0) checkPolice(c);
      continue;
    }

    c.posture = 'stand';
    const home = BUILDINGS.find(b => b.id === c.homeId);
    if (c.hunger < 30) sendTo(c, pick(BUILDINGS.filter(b => b.type === 'cafe' || b.type === 'shop')), 'shopping', 'Идет перекусить', '☕ Идет есть', 'Пора поесть.');
    else if (c.health < 45) { c.health = clamp(c.health + 40); sendTo(c, BUILDINGS[2], 'resting', 'Идет в больницу', '🏥 К врачу', 'Нужно к врачу.'); }
    else if ((isNight && c.role !== 'criminal' && c.role !== 'police') || c.energy < 25) sendTo(c, home, 'resting', 'Идет домой спать', '🏠 Домой', 'Пора спать.');
    else if (isWork && c.workId && c.role !== 'criminal') sendTo(c, BUILDINGS.find(b => b.id === c.workId), 'working', c.role === 'child' ? 'Идет в школу' : 'Идет на работу', c.role === 'child' ? '🎒 В школу' : '💼 На работу', 'Пора за дела.');
    else if (c.role === 'police') sendTo(c, pick(BUILDINGS), 'patrol', 'Патрулирует улицы', '🚔 Патруль', 'Слежу за порядком.');
    else if (c.role === 'criminal' || (c.money < 30 && c.lawfulness < 45)) sendTo(c, pick(BUILDINGS), 'prowl', 'Высматривает добычу', '🕵️ Ищет цель', 'Нужны легкие деньги...');
    else sendTo(c, pick(BUILDINGS.filter(b => ['park', 'cafe', 'shop'].includes(b.type))), 'socializing', 'Идет прогуляться', '🚶 Гуляет', 'Хочется развеяться.');
  }

  if (Math.random() < 0.12 * (gameDt / 10)) processInteractions();
}

function checkPolice(cop) {
  for (const t of world.citizens) {
    if (t.id === cop.id || t.state === 'jailed') continue;
    if (t.role === 'criminal' && Math.hypot(t.x - cop.x, t.z - cop.z) < 11 && Math.random() < 0.22) {
      pendingFX.push({ x1: cop.x, z1: cop.z, x2: t.x, z2: t.z, color: 0x3b82f6, text: '🚓 Стоять! Вы арестованы!' });
      t.state = 'jailed'; t.posture = 'sit'; t.jailTimer = rand(18000, 36000); t.x = -24; t.z = 0; t.waypoints = [];
      t.money = Math.max(0, t.money - 150);
      t.actionText = 'В камере участка'; t.shortBadge = '⛓️ Арест';
      t.thought = 'Черт, полиция сработала быстро!';
      addMemory(t, `Задержан(а) офицером ${cop.name}.`);
      cop.money += 60; cop.cooldown = 1200;
      world.stats.arrests++;
      addChronicle(`🚓 Офицер ${cop.name} арестовал(а) ${t.name}`, 'arrest');
      break;
    }
  }
}

const DIALOGUES = [
  ['«Привет! Как дела на работе?»', '«Все отлично, правда устал немного.»'],
  ['«Слышал, в переулке вчера кого-то обокрали?»', '«Да, надо быть осторожнее вечером.»'],
  ['«Отличная сегодня погода!»', '«Согласен, приятно прогуляться.»'],
  ['«Цены в магазине опять выросли...»', '«Это точно, приходится экономить.»'],
  ['«Не видел(а) нового соседа?»', '«Да, вроде спокойный человек.»']
];

function processInteractions() {
  if (world.citizens.length < 2) return;
  const a = pick(world.citizens);
  if (a.state === 'jailed' || a.state === 'resting') return;
  let b = null, bestD = 7.5;
  for (const other of world.citizens) {
    if (other.id === a.id || other.state === 'jailed' || other.state === 'resting') continue;
    const d = Math.hypot(other.x - a.x, other.z - a.z);
    if (d < bestD) { bestD = d; b = other; }
  }
  if (!b) return;

  a.facing = Math.atan2(b.x - a.x, b.z - a.z);
  b.facing = Math.atan2(a.x - b.x, a.z - b.z);

  if ((a.role === 'criminal' || (a.money < 20 && a.lawfulness < 40)) && a.cooldown <= 0 && b.role !== 'police' && b.money > 40) {
    const stolen = Math.min(b.money, Math.floor(rand(40, 170)));
    a.money += stolen; b.money -= stolen; a.cooldown = 7200;
    b.trust = clamp(b.trust - 16); b.stress = clamp(b.stress + 22); b.kindness = clamp(b.kindness - 8);
    b.thought = `Меня ограбил(а) ${a.name}!`;
    addMemory(b, `Ограблен(а) ${a.name} (-$${stolen}).`);
    if (!b.enemies.includes(a.id)) b.enemies.push(a.id);
    if (b.trust < 25 && b.money < 50 && b.role !== 'police') { b.lawfulness = clamp(b.lawfulness - 15); assignRole(b); }
    a.thought = `Удалось стащить $${stolen}.`;
    addMemory(a, `Кража у ${b.name} (+$${stolen}).`);
    world.stats.crimes++;
    pendingFX.push({ x1: a.x, z1: a.z, x2: b.x, z2: b.z, color: 0xf43f5e, text: `🕵️ Гони деньги! (-$${stolen})` });
    addChronicle(`🕵️ ${a.name} ограбил(а) ${b.name} на $${stolen}`, 'crime');
  } else if (a.kindness > 75 && a.money > 800 && (b.money < 150 || b.stress > 65) && a.cooldown <= 0) {
    const gift = Math.floor(rand(80, 200));
    a.money -= gift; b.money += gift; a.cooldown = 7200;
    b.trust = clamp(b.trust + 14); b.kindness = clamp(b.kindness + 10); b.stress = clamp(b.stress - 20);
    if (b.role === 'criminal' && Math.random() < 0.4) { b.lawfulness = clamp(b.lawfulness + 20); assignRole(b); }
    a.thought = `Помог(ла) ${b.name}.`;
    b.thought = `${a.name} подарил(а) мне $${gift}!`;
    addMemory(b, `Помощь $${gift} от ${a.name}.`);
    if (!a.friends.includes(b.id)) a.friends.push(b.id);
    if (!b.friends.includes(a.id)) b.friends.push(a.id);
    world.stats.charity++;
    pendingFX.push({ x1: a.x, z1: a.z, x2: b.x, z2: b.z, color: 0x10b981, text: `💚 Держи $${gift}, не унывай!` });
    addChronicle(`💚 Филантроп ${a.name} помог(ла) ${b.name} ($${gift})`, 'charity');
  } else if (a.age >= 18 && b.age >= 18 && !a.enemies.includes(b.id)) {
    // Stop and actually talk!
    a.state = 'talking'; a.waypoints = []; a.stateTimer = 1400; a.actionText = `Общается с ${b.name}`; a.shortBadge = '💬 Общается';
    b.state = 'talking'; b.waypoints = []; b.stateTimer = 1400; b.actionText = `Общается с ${a.name}`; b.shortBadge = '💬 Общается';
    const dlg = pick(DIALOGUES);
    a.thought = dlg[0]; b.thought = dlg[1];

    if (!a.friends.includes(b.id) && a.trust > 35 && b.trust > 35) {
      a.friends.push(b.id); b.friends.push(a.id);
      pendingFX.push({ x1: a.x, z1: a.z, x2: b.x, z2: b.z, color: 0x38bdf8, text: `💬 ${dlg[0]}` });
    } else if (!a.partnerId && !b.partnerId && a.gender !== b.gender && Math.abs(a.age - b.age) <= 15 && a.friends.includes(b.id) && Math.random() < 0.25) {
      a.partnerId = b.id; b.partnerId = a.id; b.homeId = a.homeId;
      a.thought = `Я влюбился(лась) в ${b.name}!`;
      b.thought = `Мы с ${a.name} теперь вместе!`;
      addMemory(a, `Отношения с ${b.name}.`); addMemory(b, `Отношения с ${a.name}.`);
      pendingFX.push({ x1: a.x, z1: a.z, x2: b.x, z2: b.z, color: 0xec4899, text: '❤️ Давай жить вместе!' });
      addChronicle(`❤️ ${a.name} и ${b.name} стали парой`, 'love');
    } else {
      pendingFX.push({ x1: a.x, z1: a.z, x2: b.x, z2: b.z, color: 0x38bdf8, text: `💬 ${dlg[0]}` });
    }
  }
}

function handleNewDay(cal) {
  const babies = [], dead = new Set();
  const isWinter = cal.season.id === 'winter';
  for (const c of world.citizens) {
    if (cal.day === 1) { c.age++; assignRole(c); }
    if (c.age >= 18) {
      c.money -= isWinter ? 45 : 25;
      if (c.role === 'retired') c.money += 35;
      if (c.money < 0) { c.money = 0; c.stress = clamp(c.stress + 12); if (c.lawfulness < 50) { c.lawfulness = clamp(c.lawfulness - 8); assignRole(c); } }
    }
    if (c.partnerId && c.gender === 'F' && c.age >= 20 && c.age <= 42 && c.childrenIds.length < 3 && world.citizens.length + babies.length < 130) {
      const p = world.citizens.find(x => x.id === c.partnerId);
      if (p && c.money + p.money > 300 && Math.random() < 0.16) {
        const baby = createCitizen({ age: 0, homeId: c.homeId, lastName: p.name.split(' ')[1], money: 0, birthMemory: `Родился(лась) у ${c.name} и ${p.name}.` });
        c.childrenIds.push(baby.id); p.childrenIds.push(baby.id);
        babies.push(baby); world.stats.births++;
        addChronicle(`👶 Родился(лась) ${baby.name}`, 'birth');
      }
    }
    if (c.age >= 74 && Math.random() < (c.age - 72) * 0.035) {
      dead.add(c.id); world.stats.deaths++;
      addChronicle(`🕯️ ${c.name} ушел(ла) из жизни (${c.age} лет)`, 'death');
      if (c.partnerId) { const p = world.citizens.find(x => x.id === c.partnerId); if (p) p.partnerId = null; }
    }
  }
  world.citizens = world.citizens.filter(c => !dead.has(c.id)).concat(babies);
  if (world.citizens.length < 55) world.citizens.push(createCitizen());
}

function catchUpOfflineTime() {
  if (!world.lastRealTimestamp) return;
  const elapsedSec = Math.min(86400, Math.max(0, (Date.now() - world.lastRealTimestamp) / 1000));
  if (elapsedSec > 5 && world.speed > 0) {
    const steps = Math.min(600, Math.floor(elapsedSec / 2));
    const dtPerStep = elapsedSec / Math.max(1, steps);
    for (let i = 0; i < steps; i++) stepWorld(dtPerStep);
    pendingFX = [];
    console.log(`Caught up ${Math.round(elapsedSec)}s of offline city life.`);
  }
}

async function loadState() {
  if (SUPABASE_URL && SUPABASE_KEY) {
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/city_state?id=eq.main&select=data`, {
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }
      });
      if (res.ok) {
        const rows = await res.json();
        if (rows[0]?.data?.citizens?.length) {
          world = rows[0].data;
          world.buildings = BUILDINGS;
          lastDayChecked = Math.floor(world.totalGameSeconds / GAME_SECONDS_PER_DAY);
          catchUpOfflineTime();
          console.log('Loaded world from Supabase');
          return;
        }
      }
    } catch (e) { console.error('Supabase load error:', e.message); }
  }
  try {
    if (fs.existsSync(SAVE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8'));
      if (parsed?.citizens?.length) {
        world = parsed;
        world.buildings = BUILDINGS;
        lastDayChecked = Math.floor(world.totalGameSeconds / GAME_SECONDS_PER_DAY);
        catchUpOfflineTime();
        console.log('Loaded world from local JSON');
        return;
      }
    }
  } catch (e) {}
  initWorld();
}

async function saveState() {
  world.lastRealTimestamp = Date.now();
  try { fs.writeFileSync(SAVE_FILE, JSON.stringify(world)); } catch (e) {}
  if (SUPABASE_URL && SUPABASE_KEY) {
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/city_state`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates'
        },
        body: JSON.stringify({ id: 'main', data: world, updated_at: new Date().toISOString() })
      });
    } catch (e) {}
  }
}

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (req, res) => res.json({ ok: true, citizens: world?.citizens?.length || 0 }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'sync', world, fx: [] }));
  ws.on('message', (msg) => {
    try {
      const data = JSON.parse(msg);
      if (data.type === 'setSpeed' && [0, 1, 2, 5, 10, 25, 50].includes(data.speed)) {
        world.speed = data.speed;
      }
    } catch (e) {}
  });
});

(async () => {
  await loadState();
  setInterval(() => {
    stepWorld(0.25);
    const fx = pendingFX.splice(0, pendingFX.length);
    const payload = JSON.stringify({ type: 'sync', world, fx });
    wss.clients.forEach(c => { if (c.readyState === 1) c.send(payload); });
  }, 250);

  setInterval(saveState, 15000);
  server.listen(PORT, () => console.log(`24/7 City Server listening on port ${PORT}`));
})();
