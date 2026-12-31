import styles from './views.module.css'

export function Confirmation({title,message,label,disabled,danger,focusCancel,confirm,cancel}: {
  title?:string; message:string; label:string; disabled:boolean; danger?:boolean; focusCancel?:boolean;
  confirm:()=>void; cancel:()=>void
}) {
  return <div className={styles.confirmation} role="group" aria-label="Подтверждение">
    {title && <strong>{title}</strong>}
    <p>{message}</p>
    <div className={styles.actions}>
      <button type="button" autoFocus={focusCancel} onClick={cancel}>Отмена</button>
      <button className={danger ? styles.destructivePrimary : styles.primary} type="button" disabled={disabled} onClick={confirm}>{label}</button>
    </div>
  </div>
}
