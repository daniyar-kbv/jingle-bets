import checkmark from '../../assets/sanitized/ui/icons/checkmark.svg'
import chevron from '../../assets/sanitized/ui/icons/chevron-right.svg'
import clock from '../../assets/sanitized/ui/icons/clock.svg'
import ellipsis from '../../assets/sanitized/ui/icons/ellipsis.svg'
import lock from '../../assets/sanitized/ui/icons/lock.svg'
import warning from '../../assets/sanitized/ui/icons/warning.svg'
import wifiSlash from '../../assets/sanitized/ui/icons/wifi-slash.svg'
import book from '../../assets/sanitized/ui/icons/book.svg'
import tv from '../../assets/sanitized/ui/icons/tv.svg'
import xmark from '../../assets/sanitized/ui/icons/xmark.svg'
import expand from '../../assets/sanitized/ui/icons/expand.svg'
import collapse from '../../assets/sanitized/ui/icons/collapse.svg'

const icons = { checkmark, chevron, clock, ellipsis, lock, warning, wifiSlash, book, tv, xmark, expand, collapse }

export function Symbol({name,size=20,className,down}: {
  name: keyof typeof icons; size?: number; className?: string; down?: boolean
}) {
  return <span aria-hidden="true" data-symbol={name} className={className} style={{
    inlineSize:size, blockSize:size, maskImage:`url("${icons[name]}")`, rotate:down?'90deg':undefined,
  }}/>
}
