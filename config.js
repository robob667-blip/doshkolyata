'use strict';

const path = require('path');
require('dotenv').config();

const MANAGER_EMAIL = process.env.MANAGER_EMAIL || 'robob@mail.ru';
const PORT = Number(process.env.PORT) || 3000;
const PAYMENT_MODE = process.env.PAYMENT_MODE || 'demo';

// Публичный адрес сайта: нужен для ссылок на скачивание в письмах.
// На Amvera адрес можно не задавать — подставится домен приложения.
const AMVERA_DEFAULT_URL = 'https://list-doskol-nika-vladimir64.msk1.amvera.tech';
const DEFAULT_PUBLIC_URL = process.env.AMVERA ? AMVERA_DEFAULT_URL : `http://localhost:${PORT}`;
const PUBLIC_URL = (process.env.PUBLIC_URL || DEFAULT_PUBLIC_URL).replace(/\/+$/, '');

// Комплекты рабочих листов. Файлы лежат в public/assets/pdf и отдаются только после оплаты.
const SETS = {
  reading: {
    id: 'reading',
    title: 'Комплект «Чтение»',
    short: 'Чтение',
    price: 750,
    files: [
      { id: 'reading-letter-t', title: 'Рабочий лист «Буква Т»', file: 'reading-letter-t.pdf' },
      { id: 'reading-soft-sign', title: 'Рабочий лист «Разделительный Ь»', file: 'reading-soft-sign.pdf' }
    ]
  },
  math: {
    id: 'math',
    title: 'Комплект «Математика»',
    short: 'Математика',
    price: 750,
    files: [
      { id: 'math-number-2', title: 'Рабочий лист «Знакомство с числом 2»', file: 'math-number-2.pdf' },
      { id: 'math-number-3', title: 'Рабочий лист «Математика: число 3»', file: 'math-number-3.pdf' }
    ]
  }
};

const COMBINED = {
  id: 'both',
  title: 'Оба комплекта',
  short: 'Чтение + Математика',
  price: 1200,
  files: [...SETS.reading.files, ...SETS.math.files]
};

const ORDER_OPTIONS = {
  reading: SETS.reading,
  math: SETS.math,
  both: COMBINED
};

// PDF лежат ВНЕ public/: статика их не раздаёт, файлы выдаются только через
// /api/download/:orderId/:fileId с токеном оплаченного заказа.
const PDF_DIR = path.join(__dirname, 'files');
// Заказы и письма нельзя хранить в папке проекта: на Amvera (и других PaaS)
// она пересоздаётся при перезапуске. Постоянное хранилище Amvera монтируется
// в /data (см. run.persistenceMount в amvera.yml) и помечается переменной AMVERA=1.
const IS_AMVERA = process.env.AMVERA === '1' || Boolean(process.env.AMVERA);
const DEFAULT_DATA_DIR = IS_AMVERA ? '/data' : path.join(__dirname, 'data');
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : DEFAULT_DATA_DIR;
const OUTBOX_DIR = path.join(DATA_DIR, 'outbox');

const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

module.exports = {
  MANAGER_EMAIL,
  PORT,
  PUBLIC_URL,
  PAYMENT_MODE,
  SETS,
  COMBINED,
  ORDER_OPTIONS,
  PDF_DIR,
  DATA_DIR,
  OUTBOX_DIR,
  smtpConfigured
};
