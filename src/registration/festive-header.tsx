import { HangingBall, Logo, Ornament } from './branding'
import layout from './scoreboards.module.css'

function Corner() {
  return <div aria-hidden="true">
    <Ornament kind="corner"/>
    <Ornament kind="branch"/>
    <HangingBall/>
    <Ornament kind="star"/>
  </div>
}

export function FestiveHeader() {
  return <div className={layout.garland}>
    <Corner/><Logo/><Corner/>
  </div>
}
