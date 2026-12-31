import styles from './views.module.css'

const messages = {
  join: 'Отправляем…',
  edit: 'Сохраняем…',
  set: 'Отправляем…',
  cancel: 'Отменяем…',
  retry: 'Повторяем…',
}

export type RequestAction = keyof typeof messages

export function RequestProgress({action}:{action:RequestAction}) {
  return <><span data-spinner aria-hidden="true"/>{messages[action]}</>
}

export function RequestStatus() {
  return <p className={styles.connectionMessage} role="status"><span data-spinner aria-hidden="true"/>Обновляем данные…</p>
}
