'use strict';

const form = document.getElementById('orderForm');
const result = document.getElementById('result');
const resultCard = result.querySelector('.result__card');
const resultEyebrow = document.getElementById('resultEyebrow');
const resultTitle = document.getElementById('resultTitle');
const resultText = document.getElementById('resultText');
const resultDownloads = document.getElementById('resultDownloads');
const resultFileList = document.getElementById('resultFileList');
const resultActions = result.querySelector('.result__actions');
const submitBtn = document.getElementById('submitBtn');

const FALLBACK_SETS = {
  reading: { title: 'Комплект «Чтение»', price: 750 },
  math: { title: 'Комплект «Математика»', price: 750 },
  both: { title: 'Оба комплекта', price: 1200 }
};

function money(value) {
  return `${String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₽`;
}

function setError(fieldId, message) {
  const box = document.getElementById(`error-${fieldId}`);
  const input = document.getElementById(fieldId);
  if (message) {
    box.textContent = message;
    box.hidden = false;
    if (input) input.setAttribute('aria-invalid', 'true');
  } else {
    box.textContent = '';
    box.hidden = true;
    if (input) input.removeAttribute('aria-invalid');
  }
}

function clearErrors() {
  ['setId', 'name', 'email'].forEach((f) => setError(f, ''));
}

function showResult() {
  result.hidden = false;
  result.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function renderDownloads(files) {
  resultFileList.innerHTML = '';
  if (!files || files.length === 0) {
    resultDownloads.hidden = true;
    return;
  }
  files.forEach((file) => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = file.url;
    a.textContent = file.title;
    a.setAttribute('download', '');
    li.appendChild(a);
    resultFileList.appendChild(li);
  });
  resultDownloads.hidden = false;
}

function resetResult() {
  result.hidden = true;
  resultCard.classList.remove('result--error');
  resultActions.innerHTML = '';
  renderDownloads(null);
  form.hidden = false;
  form.reset();
  clearErrors();
  submitBtn.disabled = false;
  submitBtn.textContent = 'Оформить заказ';
}

document.getElementById('resultReset').addEventListener('click', resetResult);

function mailLinkButton(email) {
  const a = document.createElement('a');
  a.className = 'btn btn--ghost btn--dark';
  a.href = `mailto:${email}`;
  a.textContent = 'Написать нам';
  resultActions.appendChild(a);
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

async function submitOrder(event) {
  event.preventDefault();
  clearErrors();

  const data = new FormData(form);
  const payload = {
    setId: String(data.get('setId') || ''),
    name: String(data.get('name') || '').trim(),
    email: String(data.get('email') || '').trim()
  };

  submitBtn.disabled = true;
  submitBtn.textContent = 'Отправляем…';

  try {
    const response = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const json = await readJson(response);

    if (response.status === 422) {
      const errors = json.errors || {};
      if (errors.setId) setError('setId', errors.setId);
      if (errors.name) setError('name', errors.name);
      if (errors.email) setError('email', errors.email);
      resultCard.classList.add('result--error');
      resultEyebrow.textContent = 'Не получилось';
      resultTitle.textContent = 'Проверьте форму';
      resultText.textContent = json.message || 'Некоторые поля заполнены неверно.';
      showResult();
      return;
    }

    if (!response.ok) {
      throw new Error(json.message || 'Сервер не принял заказ.');
    }

    const order = json.order;
    form.hidden = true;
    resultCard.classList.remove('result--error');
    resultEyebrow.textContent = `Заказ № ${order.number}`;
    resultTitle.textContent = `${order.title} — ${money(order.price)}`;
    resultText.textContent = 'Заказ создан. Нажмите «Подтвердить оплату», чтобы получить файлы рабочих листов.';
    resultDownloads.hidden = true;

    const payBtn = document.createElement('button');
    payBtn.type = 'button';
    payBtn.className = 'btn btn--primary';
    payBtn.textContent = 'Подтвердить оплату';
    payBtn.addEventListener('click', () => confirmPayment(order.id, payBtn));
    resultActions.appendChild(payBtn);
    mailLinkButton('robob@mail.ru');
    showResult();
  } catch (error) {
    resultCard.classList.add('result--error');
    resultEyebrow.textContent = 'Ошибка';
    resultTitle.textContent = 'Заказ не отправлен';
    resultText.textContent = `${error.message}. Попробуйте ещё раз или напишите нам на robob@mail.ru.`;
    resultActions.innerHTML = '';
    mailLinkButton('robob@mail.ru');
    showResult();
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Оформить заказ';
  }
}

async function confirmPayment(orderId, button) {
  button.disabled = true;
  button.textContent = 'Подтверждаем…';

  try {
    const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/pay`, { method: 'POST' });
    const json = await readJson(response);

    if (!response.ok) {
      throw new Error(json.message || 'Не удалось подтвердить оплату.');
    }

    const order = json.order;
    resultCard.classList.remove('result--error');
    resultEyebrow.textContent = `Заказ № ${order.number} оплачен`;
    resultTitle.textContent = `${order.title} — ${money(order.price)}`;

    const mailNote =
      json.mail && json.mail.manager && json.mail.manager.transport === 'smtp'
        ? 'Письмо с файлами отправлено на вашу почту и нам на robob@mail.ru.'
        : json.mail && json.mail.manager && json.mail.manager.transport === 'outbox'
          ? 'Локальная проверка: письма сохранены в папке outbox — там видно текст для покупателя и для robob@mail.ru.'
          : 'Файлы доступны по ссылкам ниже и продублированы письмом.';

    resultText.textContent = `Спасибо! Заказ на сумму ${money(order.price)} оплачен. ${mailNote}`;
    renderDownloads(json.downloads);

    resultActions.innerHTML = '';
    const done = document.createElement('span');
    done.className = 'btn btn--ghost';
    done.textContent = '✓ Оплата получена';
    resultActions.appendChild(done);
    mailLinkButton('robob@mail.ru');
  } catch (error) {
    resultCard.classList.add('result--error');
    resultEyebrow.textContent = 'Ошибка оплаты';
    resultTitle.textContent = 'Оплата не подтверждена';
    resultText.textContent = `${error.message} Заказ сохранён — напишите нам на robob@mail.ru, и мы подтвердим его вручную.`;
    button.disabled = false;
    button.textContent = 'Повторить оплату';
  }
}

form.addEventListener('submit', submitOrder);