'use strict';

const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { OUTBOX_DIR, PDF_DIR, PUBLIC_URL, MANAGER_EMAIL, smtpConfigured } = require('../config');

let transporter = null;
if (smtpConfigured) {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 465,
    secure: String(process.env.SMTP_SECURE ?? 'true') !== 'false',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPrice(value) {
  return `${String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₽`;
}

function downloadUrl(order, fileId) {
  return `${PUBLIC_URL}/api/download/${encodeURIComponent(order.id)}/${encodeURIComponent(fileId)}?token=${encodeURIComponent(order.token)}`;
}

function layout(title, bodyHtml) {
  return `<!doctype html>
<html lang="ru">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:24px 12px;background:#FBF4E8;font-family:'Segoe UI',Arial,sans-serif;color:#3B2F2A;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#FFFDF8;border:1px solid #EADFCB;border-radius:16px;">
    <tr><td style="padding:28px 28px 8px 28px;">
      <div style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#A8573A;font-weight:600;">Дошколята · рабочие листы</div>
    </td></tr>
    <tr><td style="padding:8px 28px 28px 28px;font-size:16px;line-height:1.6;">
      ${bodyHtml}
    </td></tr>
  </table>
</body>
</html>`;
}

function buildCustomerMail(order) {
  const name = escapeHtml(order.name);
  const rows = order.files
    .map(
      (f) => `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #F0E6D4;">${escapeHtml(f.title)}</td>
        <td style="padding:10px 0;border-bottom:1px solid #F0E6D4;text-align:right;white-space:nowrap;">
          <a href="${escapeHtml(downloadUrl(order, f.id))}" style="color:#A8573A;font-weight:600;">Скачать PDF</a>
        </td>
      </tr>`
    )
    .join('');

  const body = `
    <h1 style="margin:0 0 12px;font-family:Georgia,'Times New Roman',serif;font-size:24px;line-height:1.25;color:#3B2F2A;">Спасибо за заказ, ${name}!</h1>
    <p style="margin:0 0 16px;">Оплата получена. Ваш заказ <b>№ ${escapeHtml(order.number)}</b> — ${escapeHtml(order.title)} — подтверждён.</p>
    <p style="margin:0 0 8px;font-weight:600;">Ваши рабочие листы:</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;">${rows}</table>
    <p style="margin:0 0 16px;font-size:14px;color:#6E5F55;">Файлы также приложены к этому письму. Их удобно печатать на листах A4.</p>
    <p style="margin:0;font-size:14px;color:#6E5F55;">Если что-то не открылось или не пришло — просто ответьте на это письмо или напишите нам: <a href="mailto:${MANAGER_EMAIL}" style="color:#A8573A;">${MANAGER_EMAIL}</a>.</p>
  `;

  return {
    to: order.email,
    subject: `Ваш заказ № ${order.number} оплачен — рабочие листы во вложении`,
    text: `Спасибо за заказ, ${order.name}!\n\nЗаказ № ${order.number} (${order.title}) оплачен.\nСкачать рабочие листы:\n${order.files
      .map((f) => `- ${f.title}: ${downloadUrl(order, f.id)}`)
      .join('\n')}\n\nФайлы также приложены к письму.\n\nВопросы: ${MANAGER_EMAIL}`,
    html: layout(`Заказ № ${order.number} оплачен`, body)
  };
}

function buildManagerMail(order) {
  const rows = order.files.map((f) => `<li style="margin:0 0 6px;">${escapeHtml(f.title)}</li>`).join('');
  const body = `
    <h1 style="margin:0 0 12px;font-family:Georgia,'Times New Roman',serif;font-size:22px;line-height:1.25;">Новый оплаченный заказ</h1>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;font-size:15px;">
      <tr><td style="padding:6px 0;color:#6E5F55;width:150px;">Номер заказа</td><td style="padding:6px 0;font-weight:600;">№ ${escapeHtml(order.number)}</td></tr>
      <tr><td style="padding:6px 0;color:#6E5F55;">Комплект</td><td style="padding:6px 0;font-weight:600;">${escapeHtml(order.title)}</td></tr>
      <tr><td style="padding:6px 0;color:#6E5F55;">Сумма</td><td style="padding:6px 0;font-weight:600;">${formatPrice(order.price)}</td></tr>
      <tr><td style="padding:6px 0;color:#6E5F55;">Покупатель</td><td style="padding:6px 0;font-weight:600;">${escapeHtml(order.name)}</td></tr>
      <tr><td style="padding:6px 0;color:#6E5F55;">E-mail</td><td style="padding:6px 0;"><a href="mailto:${escapeHtml(order.email)}" style="color:#A8573A;font-weight:600;">${escapeHtml(order.email)}</a></td></tr>
      <tr><td style="padding:6px 0;color:#6E5F55;">Оплачен</td><td style="padding:6px 0;">${escapeHtml(order.paidAt || order.createdAt)}</td></tr>
      <tr><td style="padding:6px 0;color:#6E5F55;">Режим оплаты</td><td style="padding:6px 0;">${escapeHtml(order.paymentMode || 'demo')}</td></tr>
    </table>
    <p style="margin:0 0 8px;font-weight:600;">Файлы в заказе:</p>
    <ul style="margin:0 0 16px;padding-left:20px;">${rows}</ul>
    <p style="margin:0;font-size:14px;color:#6E5F55;">Письмо покупателю отправлено на ${escapeHtml(order.email)}.</p>
  `;

  return {
    to: MANAGER_EMAIL,
    subject: `Новый оплаченный заказ № ${order.number} — ${order.title}, ${formatPrice(order.price)}`,
    text: `Новый оплаченный заказ № ${order.number}\n\nКомплект: ${order.title}\nСумма: ${formatPrice(order.price)}\nПокупатель: ${order.name}\nE-mail: ${order.email}\nОплачен: ${order.paidAt || order.createdAt}\n\nФайлы:\n${order.files
      .map((f) => `- ${f.title}`)
      .join('\n')}`,
    html: layout(`Заказ № ${order.number}`, body)
  };
}

function saveToOutbox(mail, meta) {
  fs.mkdirSync(OUTBOX_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeTo = mail.to.replace(/[^a-z0-9@._-]/gi, '_');
  const base = `${stamp}_${safeTo}_${meta.kind}`;
  fs.writeFileSync(path.join(OUTBOX_DIR, `${base}.html`), mail.html, 'utf8');
  fs.writeFileSync(
    path.join(OUTBOX_DIR, `${base}.json`),
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        kind: meta.kind,
        orderId: meta.orderId,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
        attachments: (mail.attachments || []).map((a) => a.filename),
        transport: meta.transport
      },
      null,
      2
    ),
    'utf8'
  );
  return path.join(OUTBOX_DIR, `${base}.html`);
}

/**
 * Отправляет письмо. Если SMTP не настроен (локальная проверка) — сохраняет письмо в outbox.
 * Возвращает { ok, transport: 'smtp' | 'outbox', error? }.
 */
async function sendMail(mail, meta) {
  if (transporter) {
    try {
      await transporter.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, ...mail });
      saveToOutbox(mail, { ...meta, transport: 'smtp' });
      return { ok: true, transport: 'smtp' };
    } catch (error) {
      saveToOutbox(mail, { ...meta, transport: 'smtp-error' });
      return { ok: false, transport: 'smtp', error: error.message };
    }
  }
  saveToOutbox(mail, { ...meta, transport: 'outbox' });
  return { ok: true, transport: 'outbox' };
}

async function sendOrderEmails(order) {
  const customer = buildCustomerMail(order);
  customer.attachments = order.files
    .map((f) => {
      const p = path.join(PDF_DIR, f.file);
      return fs.existsSync(p) ? { filename: f.file, path: p, contentType: 'application/pdf' } : null;
    })
    .filter(Boolean);

  const manager = buildManagerMail(order);

  const customerResult = await sendMail(customer, { kind: 'customer', orderId: order.id });
  const managerResult = await sendMail(manager, { kind: 'manager', orderId: order.id });

  return { customer: customerResult, manager: managerResult };
}

module.exports = { sendOrderEmails, downloadUrl, smtpConfigured };
