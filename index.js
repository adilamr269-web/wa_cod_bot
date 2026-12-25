import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  jidNormalizedUser,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import readline from 'readline';
import fs from 'fs';
import path from 'path';

const PREFIX = '.';
const USE_PAIRING_CODE = true;
const DEVELOPERS = ['249911771037'];
const SESSIONS_DIR = './sessions';
const SETTINGS_FILE = './group_settings.json';
const BOT_START_TIME = Date.now();

if (!fs.existsSync(SESSIONS_DIR)) fs.mkdirSync(SESSIONS_DIR, { recursive: true });

function loadSettings() {
  if (!fs.existsSync(SETTINGS_FILE)) return { groups: {} };
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
  } catch {
    return { groups: {} };
  }
}

function saveSettings(data) {
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(data, null, 2));
}

const settings = loadSettings();
function getGroupConfig(jid) {
  if (!settings.groups[jid]) {
    settings.groups[jid] = { muted: [], antiContact: false, antiLink: false };
    saveSettings(settings);
  }
  return settings.groups[jid];
}

const onlineUsers = new Map();
const subBots = new Map();
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise((res) => rl.question(q, res));

function formatUptime(ms) {
  const s = Math.floor(ms / 1000);
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

function extractText(msg) {
  return (
    msg.message?.conversation ||
    msg.message?.extendedTextMessage?.text ||
    msg.message?.imageMessage?.caption ||
    msg.message?.videoMessage?.caption ||
    ''
  ).trim();
}

function getQuotedParticipant(msg) {
  return (
    msg.message?.extendedTextMessage?.contextInfo?.participant ||
    msg.message?.imageMessage?.contextInfo?.participant ||
    msg.message?.videoMessage?.contextInfo?.participant ||
    null
  );
}

function getQuotedKey(msg, jid) {
  const ctx =
    msg.message?.extendedTextMessage?.contextInfo ||
    msg.message?.imageMessage?.contextInfo ||
    msg.message?.videoMessage?.contextInfo;
  if (!ctx?.stanzaId || !ctx?.participant) return null;
  return { remoteJid: jid, fromMe: false, id: ctx.stanzaId, participant: ctx.participant };
}

function hasContactMessage(msg) {
  return Boolean(msg.message?.contactMessage || msg.message?.contactsArrayMessage);
}

function hasLinkMessage(msg) {
  return /(https?:\/\/|www\.|chat\.whatsapp\.com\/|t\.me\/)/i.test(extractText(msg));
}

function getSenderJid(msg, jid) {
  if (msg.key.fromMe) return jidNormalizedUser(msg.key.participant || '');
  return jidNormalizedUser(msg.key.participant || jid);
}

function isDeveloper(msg, jid) {
  const senderNum = getSenderJid(msg, jid).split('@')[0].replace(/\D/g, '');
  return DEVELOPERS.includes(senderNum);
}

async function isGroupAdmin(sock, jid, userJid) {
  if (!jid.endsWith('@g.us')) return false;
  const meta = await sock.groupMetadata(jid);
  const target = jidNormalizedUser(userJid);
  return meta.participants.some(
    (p) => jidNormalizedUser(p.id) === target && (p.admin === 'admin' || p.admin === 'superadmin')
  );
}

async function requireAdminOrDev(sock, jid, msg) {
  if (!jid.endsWith('@g.us')) {
    await sock.sendMessage(jid, { text: '⚠️ هذا الأمر مخصص للقروبات فقط.' }, { quoted: msg });
    return false;
  }
  if (isDeveloper(msg, jid)) return true;
  const ok = await isGroupAdmin(sock, jid, getSenderJid(msg, jid));
  if (!ok) await sock.sendMessage(jid, { text: '⛔ هذا الأمر مخصص للمشرفين فقط.' }, { quoted: msg });
  return ok;
}

const commands = {
  async بوت({ sock, jid, msg }) {
    await sock.sendMessage(
      jid,
      { text: '⸙ مَـرْحَـب ⸙نــحــن 𝐏𝐫𝐨𝐟𝐞𝐬𝐬𝐢𝐨𝐧𝐚𝐥𝐬\n⸙ المُـطَـوِّر ⸙ 𝒜ℳℛ𝒪' },
      { quoted: msg }
    );
  },
  async اوامر({ sock, jid, msg }) {
    const t0 = Date.now();
    const senderNum = getSenderJid(msg, jid).split('@')[0].replace(/\D/g, '');
    await sock.sendMessage(
      jid,
      {
        text: [
          '─➴ 𝐏𝐫𝐨𝐟𝐞𝐬𝐬𝐢𝐨𝐧𝐚𝐥𝐬 𝐁𝐎𝐓 ➴─',
          `👤 الاسم: ${msg.pushName || 'مستخدم'}`,
          `📱 الرقم: ${senderNum || 'غير ظاهر'}`,
          `⚡ البينج: ${((Date.now() - t0) / 1000).toFixed(4)}s`,
          `⏱️ التشغيل: ${formatUptime(Date.now() - BOT_START_TIME)}`,
          'اكتب `.ادمن` لقائمة الأدمن.',
        ].join('\n'),
      },
      { quoted: msg }
    );
  },
  async ادمن({ sock, jid, msg }) {
    if (!(await requireAdminOrDev(sock, jid, msg))) return;
    await sock.sendMessage(
      jid,
      {
        text: [
          '• .منشن',
          '• .طرد (بالرد)',
          '• .ترقيه (بالرد)',
          '• .المتصلين',
          '• .حذف (بالرد)',
          '• .كتم (بالرد)',
          '• .إلغاء_الكتم (بالرد)',
          '• .مضادة_جهات_الاتصال',
          '• .مضادة_الروابط',
          '• .تفريغ',
        ].join('\n'),
      },
      { quoted: msg }
    );
  },
  async منشن({ sock, jid, args, msg }) {
    if (!(await requireAdminOrDev(sock, jid, msg))) return;
    const meta = await sock.groupMetadata(jid);
    const members = meta.participants.map((p) => p.id);
    const list = members.map((id, i) => `${i + 1}. @${id.split('@')[0]}`).join('\n');
    await sock.sendMessage(jid, { text: `📢 *${args.join(' ') || 'نداء عام'}*\n\n${list}`, mentions: members }, { quoted: msg });
  },
  async طرد({ sock, jid, msg }) {
    if (!(await requireAdminOrDev(sock, jid, msg))) return;
    const target = getQuotedParticipant(msg);
    if (!target) return sock.sendMessage(jid, { text: '⚠️ رد على رسالة العضو.' }, { quoted: msg });
    await sock.groupParticipantsUpdate(jid, [jidNormalizedUser(target)], 'remove');
  },
  async ترقيه({ sock, jid, msg }) {
    if (!(await requireAdminOrDev(sock, jid, msg))) return;
    const target = getQuotedParticipant(msg);
    if (!target) return sock.sendMessage(jid, { text: '⚠️ رد على رسالة العضو.' }, { quoted: msg });
    await sock.groupParticipantsUpdate(jid, [jidNormalizedUser(target)], 'promote');
  },
  async المتصلين({ sock, jid, msg }) {
    if (!(await requireAdminOrDev(sock, jid, msg))) return;
    const map = onlineUsers.get(jid);
    const now = Date.now();
    const active = map ? [...map.entries()].filter(([, ts]) => now - ts <= 900000).map(([u]) => `@${u.split('@')[0]}`) : [];
    await sock.sendMessage(jid, { text: active.length ? `🟢 المتصلون:\n${active.join('\n')}` : '🟢 لا يوجد متصلون حالياً.' }, { quoted: msg });
  },
  async حذف({ sock, jid, msg }) {
    if (!(await requireAdminOrDev(sock, jid, msg))) return;
    const key = getQuotedKey(msg, jid);
    if (key) await sock.sendMessage(jid, { delete: key });
  },
  async كتم({ sock, jid, msg }) {
    if (!(await requireAdminOrDev(sock, jid, msg))) return;
    const target = getQuotedParticipant(msg);
    if (!target) return;
    const u = jidNormalizedUser(target);
    const cfg = getGroupConfig(jid);
    if (!cfg.muted.includes(u)) { cfg.muted.push(u); saveSettings(settings); }
    await sock.sendMessage(jid, { text: `🔇 تم كتم @${u.split('@')[0]}`, mentions: [u] }, { quoted: msg });
  },
  async إلغاء_الكتم({ sock, jid, msg }) {
    if (!(await requireAdminOrDev(sock, jid, msg))) return;
    const target = getQuotedParticipant(msg);
    if (!target) return;
    const u = jidNormalizedUser(target);
    const cfg = getGroupConfig(jid);
    cfg.muted = cfg.muted.filter((x) => x !== u);
    saveSettings(settings);
    await sock.sendMessage(jid, { text: `🔊 تم إلغاء كتم @${u.split('@')[0]}`, mentions: [u] }, { quoted: msg });
  },
  async مضادة_جهات_الاتصال({ sock, jid, args, msg }) {
    if (!(await requireAdminOrDev(sock, jid, msg))) return;
    const cfg = getGroupConfig(jid);
    cfg.antiContact = args[0] === 'تشغيل' ? true : args[0] === 'ايقاف' ? false : !cfg.antiContact;
    saveSettings(settings);
    await sock.sendMessage(jid, { text: `📇 مضادة جهات الاتصال: ${cfg.antiContact ? 'مفعّلة' : 'متوقفة'}` }, { quoted: msg });
  },
  async مضادة_الروابط({ sock, jid, args, msg }) {
    if (!(await requireAdminOrDev(sock, jid, msg))) return;
    const cfg = getGroupConfig(jid);
    cfg.antiLink = args[0] === 'تشغيل' ? true : args[0] === 'ايقاف' ? false : !cfg.antiLink;
    saveSettings(settings);
    await sock.sendMessage(jid, { text: `🔗 مضادة الروابط: ${cfg.antiLink ? 'مفعّلة' : 'متوقفة'}` }, { quoted: msg });
  },
  async تفريغ({ sock, jid, msg }) {
    if (!jid.endsWith('@g.us') || !isDeveloper(msg, jid)) return;
    const meta = await sock.groupMetadata(jid);
    const botId = jidNormalizedUser(sock.user?.id || '');
    const list = meta.participants.filter((p) => !p.admin && jidNormalizedUser(p.id) !== botId).map((p) => jidNormalizedUser(p.id));
    await sock.sendMessage(jid, { text: 'تم نكحكم 🤏🫦' });
    for (let i = 0; i < list.length; i += 10) {
      await sock.groupParticipantsUpdate(jid, list.slice(i, i + 10), 'remove');
      await new Promise((r) => setTimeout(r, 1200));
    }
  },
  async تنصيب({ sock, jid, args, msg, isMainBot }) {
    if (!isDeveloper(msg, jid) || !isMainBot) return;
    const phone = args.join('').replace(/\D/g, '');
    if (phone.length < 9) return sock.sendMessage(jid, { text: '⚡ مثال: .تنصيب 249912345678' }, { quoted: msg });
    await startSubBot({ phone, replySock: sock, replyJid: jid, replyMsg: msg });
  },
};

async function startSubBot({ phone, replySock, replyJid, replyMsg }) {
  const sessionPath = path.join(SESSIONS_DIR, phone);
  const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
  const { version } = await fetchLatestBaileysVersion();
  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    browser: ['Termux-SubBot', 'Chrome', '1.0.0'],
  });
  subBots.set(phone, sock);
  sock.ev.on('creds.update', saveCreds);

  if (!sock.authState.creds.registered) {
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(phone);
        if (replySock && replyJid) {
          await replySock.sendMessage(replyJid, { text: `⚡ كود التنصيب ${phone}: \`${code}\`` }, { quoted: replyMsg });
        }
      } catch {
        subBots.delete(phone);
      }
    }, 4000);
  }

  sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
    if (connection === 'close') {
      const loggedOut = lastDisconnect?.error?.output?.statusCode === DisconnectReason.loggedOut;
      if (!loggedOut) setTimeout(() => startSubBot({ phone }), 4000);
      else {
        subBots.delete(phone);
        fs.rmSync(sessionPath, { recursive: true, force: true });
      }
    }
  });

  attachMessageHandler(sock, false);
}

function attachMessageHandler(sock, isMainBot) {
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    const msg = messages[0];
    if (!msg?.message) return;
    const jid = msg.key.remoteJid;
    const senderJid = getSenderJid(msg, jid);
    if (jid.endsWith('@g.us') && senderJid) {
      if (!onlineUsers.has(jid)) onlineUsers.set(jid, new Map());
      onlineUsers.get(jid).set(senderJid, Date.now());
    }
    if (jid.endsWith('@g.us') && !msg.key.fromMe) {
      const cfg = getGroupConfig(jid);
      const isAdmin = await isGroupAdmin(sock, jid, senderJid);
      if (!isAdmin && !isDeveloper(msg, jid)) {
        if (cfg.muted.includes(senderJid)) {
          await sock.sendMessage(jid, { text: 'قفل فمك🤏🫦' }, { quoted: msg });
          await sock.sendMessage(jid, { delete: msg.key });
          return;
        }
        if ((cfg.antiContact && hasContactMessage(msg)) || (cfg.antiLink && hasLinkMessage(msg))) {
          await sock.sendMessage(jid, { delete: msg.key });
          return;
        }
      }
    }
    const text = extractText(msg);
    if (!text.startsWith(PREFIX)) return;
    const [rawCmd, ...args] = text.slice(PREFIX.length).split(/\s+/);
    const handler = commands[rawCmd?.toLowerCase()];
    if (handler) await handler({ sock, jid, args, msg, text, isMainBot }).catch(() => {});
  });
}

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState('./auth_info');
  const { version } = await fetchLatestBaileysVersion();
  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    browser: ['Termux', 'Chrome', '1.0.0'],
  });

  let pairingRequested = false;
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (!USE_PAIRING_CODE && qr) qrcode.generate(qr, { small: true });
    if (connection === 'connecting' && USE_PAIRING_CODE && !sock.authState.creds.registered && !pairingRequested) {
      pairingRequested = true;
      const envPhone = (process.env.BOT_PHONE || '').replace(/\D/g, '');
      const phone = envPhone || (await ask('أدخل رقم الواتساب بدون +: ')).replace(/\D/g, '');
      setTimeout(async () => {
        try {
          const code = await sock.requestPairingCode(phone);
          console.log(`\nكود الربط (Pairing Code): ${code}\n`);
        } catch (e) {
          pairingRequested = false;
          console.error('خطأ في طلب الكود:', e?.message || e);
        }
      }, 4000);
    }

    if (connection === 'close') {
      pairingRequested = false;
      const loggedOut = lastDisconnect?.error?.output?.statusCode === DisconnectReason.loggedOut;
      if (!loggedOut) setTimeout(startBot, 4000);
    } else if (connection === 'open') {
      console.log('تم ربط البوت الرئيسي بنجاح وجاهز للأوامر!');
      const savedPhones = fs.readdirSync(SESSIONS_DIR).filter((p) => /^\d+$/.test(p));
      for (const phone of savedPhones) {
        if (!subBots.has(phone)) startSubBot({ phone });
      }
    }
  });

  attachMessageHandler(sock, true);
}

startBot();
