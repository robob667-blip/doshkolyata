'use strict';

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const {
  PORT,
  PUBLIC_URL,
  PAYMENT_MODE,
  ORDER_OPTIONS,
  PDF_DIR,
  DATA_DIR,
  OUTBOX_DIR,
  MANAGER_EMAIL,
  smtpConfigured
} = require('./config');
const { addOrder, findOrder, updateOrder } = require('./lib/store');
const { sendOrderEmails, downloadUrl } = require('./lib/mailer');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function publicOrder(order) {
  return {
    id: order.id,
    number: order.number,
    setId: order.setId,
    title: order.title,
    price: order.price,
    name: order.name,
    email: order.email,
    status: order.status,
    createdAt: order.createdAt,
    paidAt: order.paidAt || null
  };
}

function orderDownloads(order) {
  return order.files.map((f) => ({
    id: f.id,
    title: f.title,
    url: downloadUrl(order, f.id)
  }));
}

function validateOrderInput(body) {
  const errors = {};
  const setId = typeof body?.setId === 'string' ? body.setId : '';
  const name = typeof body?.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

  if (!ORDER_OPTIONS[setId]) {
    errors.setId = 'Выберите один из комплектов.';
  }
  if (name.length < 2) {
    errors.name = 'Укажите имя — минимум 2 символа.';
  } else if (name.length > 80) {
    errors.name = 'Имя слишком длинное — до 80 символов.';
  }
  if (!email) {
    errors.email = 'Укажите электронную почту — на неё придёт заказ.';
  } else if (email.length > 120 || !EMAIL_RE.test(email)) {
    errors.email = 'Проверьте адрес почты: похоже, в нём опечатка.';
  }

  return { errors, data: { setId, name, email } };
}

function makeOrderNumber() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const tail = String(crypto.randomInt(0, 10000)).padStart(4, '0');
  return `DS-${y}${m}${d}-${tail}`;
}

// Простой healthcheck для PaaS-платформ (Amvera и др.)
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/config', (req, res) => {
  res.json({
    paymentMode: PAYMENT_MODE,
    smtpConfigured,
    managerEmail: MANAGER_EMAIL,
    sets: Object.values(ORDER_OPTIONS).map((s) => ({
      id: s.id,
      title: s.title,
      short: s.short,
      price: s.price,
      files: s.files.map((f) => ({ id: f.id, title: f.title }))
    }))
  });
});

app.post('/api/orders', (req, res) => {
  const { errors, data } = validateOrderInput(req.body);
  if (Object.keys(errors).length > 0) {
    return res.status(422).json({ message: 'Проверьте данные заказа.', errors });
  }

  const set = ORDER_OPTIONS[data.setId];
  const order = {
    id: crypto.randomUUID(),
    number: makeOrderNumber(),
    token: crypto.randomBytes(16).toString('hex'),
    setId: set.id,
    title: set.title,
    price: set.price,
    files: set.files,
    name: data.name,
    email: data.email,
    status: 'pending_payment',
    paymentMode: PAYMENT_MODE,
    createdAt: new Date().toISOString(),
    paidAt: null
  };

  addOrder(order);
  return res.status(201).json({ order: publicOrder(order) });
});

app.post('/api/orders/:id/pay', async (req, res) => {
  const order = findOrder(req.params.id);
  if (!order) {
    return res.status(404).json({ message: 'Заказ не найден.' });
  }

  // Идемпотентность: повторное нажатие «Оплатить» не создаёт дублей писем.
  if (order.status === 'paid') {
    return res.json({
      order: publicOrder(order),
      downloads: orderDownloads(order),
      mail: order.mail || null,
      alreadyPaid: true
    });
  }

  // В демо-режиме оплата подтверждается сразу. Для реального эквайринга сюда
  // подключается проверка уведомления платёжного провайдера.
  const paidOrder = updateOrder(order.id, {
    status: 'paid',
    paidAt: new Date().toISOString()
  });

  const mail = await sendOrderEmails(paidOrder);
  const saved = updateOrder(order.id, { mail });

  return res.json({
    order: publicOrder(saved),
    downloads: orderDownloads(saved),
    mail
  });
});

app.get('/api/orders/:id', (req, res) => {
  const order = findOrder(req.params.id);
  if (!order) {
    return res.status(404).json({ message: 'Заказ не найден.' });
  }
  return res.json({ order: publicOrder(order) });
});

app.get('/api/download/:id/:fileId', (req, res) => {
  const order = findOrder(req.params.id);
  if (!order || order.status !== 'paid') {
    return res.status(403).send('Ссылка доступна только после оплаты заказа.');
  }
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (!token || token !== order.token) {
    return res.status(403).send('Ссылка недействительна.');
  }
  const file = order.files.find((f) => f.id === req.params.fileId);
  if (!file) {
    return res.status(404).send('Файл не найден.');
  }
  return res.download(path.join(PDF_DIR, file.file), file.file);
});

app.use('/api', (req, res) => {
  res.status(404).json({ message: 'Метод не найден.' });
});

app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Некорректный запрос.' });
  }
  console.error(err);
  return res.status(500).json({ message: 'Внутренняя ошибка сервера. Попробуйте ещё раз.' });
});

app.listen(PORT, () => {
  console.log(`Сайт запущен: ${PUBLIC_URL}`);
  console.log(`Данные (заказы и письма): ${DATA_DIR}`);
  console.log(`Оплата: ${PAYMENT_MODE === 'demo' ? 'демо-режим (без списания)' : PAYMENT_MODE}`);
  console.log(
    smtpConfigured
      ? `Почта: SMTP ${process.env.SMTP_HOST}, письма покупателю и на ${MANAGER_EMAIL}`
      : `Почта: SMTP не настроен — письма сохраняются в папку ${OUTBOX_DIR}`
  );
  if (/^https?:\/\/(localhost|127\.0\.0\.1)/.test(PUBLIC_URL)) {
    console.warn(
      `Внимание: PUBLIC_URL = ${PUBLIC_URL}. Ссылки на PDF в письмах будут вести на localhost. ` +
        'Задайте PUBLIC_URL в переменных окружения приложения.'
    );
  }
});
