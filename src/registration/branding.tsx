import chip from '../../assets/sanitized/ui/chip.svg'
import ball from '../../assets/sanitized/ui/holiday/ball.svg'
import branch from '../../assets/sanitized/ui/holiday/branch.svg'
import corner from '../../assets/sanitized/ui/holiday/corner.svg'
import divider from '../../assets/sanitized/ui/holiday/divider.svg'
import star from '../../assets/sanitized/ui/holiday/star.svg'
import logo from '../../assets/sanitized/ui/logo.png'
import styles from './branding.module.css'

const ornaments = { ball, branch, corner, divider, star }
const portraits = import.meta.glob<string>('../../assets/sanitized/ui/portraits/*.png', {
  eager: true, import: 'default', query: '?url',
})

export function portraitUrl(key: string) {
  return portraits[`../../assets/sanitized/ui/portraits/${key}.png`]
}

export function Logo({ variant = 'full', decorative = false, className }: {
  variant?: 'full' | 'compact' | 'mark'; decorative?: boolean; className?: string
}) {
  return <span className={[styles.logo, styles[variant], className].filter(Boolean).join(' ')}>
    <img src={logo} alt={decorative ? '' : variant === 'full' ? 'Jingle Bets · Новогоднее казино' : 'Jingle Bets'}/>
  </span>
}

export function Chip({ className }: { className?: string }) {
  return <img className={className} src={chip} alt="" aria-hidden="true"/>
}

export function Ornament({ kind, className }: { kind: keyof typeof ornaments; className?: string }) {
  return <img className={className} src={ornaments[kind]} alt="" aria-hidden="true"/>
}

export function HangingBall({ className }: { className?: string }) {
  return <span className={[styles.hangingBall, className].filter(Boolean).join(' ')} aria-hidden="true">
    <Ornament kind="ball"/>
  </span>
}
