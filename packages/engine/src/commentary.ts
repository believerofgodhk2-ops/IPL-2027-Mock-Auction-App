import { hash01 } from './rules.ts'
import type { PlayerInfo, TeamId } from './types.ts'
import type { View } from './view.ts'

/** Turns what just changed in an auction into spoken lines. Pure: no speech, no clock, no randomness beyond the lot itself. */
export type LineKind = 'intro' | 'bid' | 'pass' | 'warn' | 'result' | 'event'
export interface Line { kind: LineKind; text: string; /** Shorter wording for 4x playback. */ brief?: string }
export interface Cast { info: Record<string, PlayerInfo>; names: Record<TeamId, string> }

const SHORT: Record<TeamId, string> = { CSK: 'Chennai', MI: 'Mumbai', RCB: 'Bengaluru', KKR: 'Kolkata', SRH: 'Hyderabad', RR: 'Rajasthan', DC: 'Delhi', PBKS: 'Punjab', GT: 'Gujarat', LSG: 'Lucknow' }
const THE = /^(west indies|usa|united states|netherlands|uae|united arab emirates)$/i
export const spokenMoney = (lakh: number) => { const cr = Math.floor(lakh / 100), l = lakh % 100; return [cr && `${cr} crore`, (l || !cr) && `${l} lakh`].filter(Boolean).join(' ') }
export const spokenRole = (p: PlayerInfo) => p.role === 'BOWLER' ? (p.roles[0] === 'S' ? 'spin bowler' : 'pace bowler') : p.role === 'BATTER' ? (p.roles[0] === 'O' ? 'opening batter' : 'batter') : p.role === 'WICKETKEEPER' ? 'wicketkeeper' : 'all-rounder'
const country = (c: string) => (THE.test(c) ? `the ${c}` : c)
const pick = (key: string, ...o: string[]) => o[Math.floor(hash01(key) * o.length)]!
const an = (s: string) => (/^[aeiou]/i.test(s) ? 'an' : 'a')

function intro(v: View, c: Cast): Line {
  const l = v.lot!, p = c.info[l.pid]!, back = (v.players[l.pid]?.skips ?? 0) > 0 || l.round === 'accel', role = spokenRole(p)
  const lead = back ? pick('b' + l.no, 'Back on the block', 'Returning to the auction') : l.no === 1 ? 'Welcome to the auction. First up' : pick('i' + l.no, 'Next up', 'Next in', 'On the block now', 'Up next')
  return { kind: 'intro', text: `${lead}, ${p.name}. ${an(role) === 'an' ? 'An' : 'A'} ${role} from ${country(p.country)}. ${p.capped ? 'Capped' : 'Uncapped'}, with a base price of ${spokenMoney(p.base)}.`, brief: `${p.name}, ${role}, ${p.country}.` }
}
const MARKS = [500, 1000, 1500, 2000, 2500, 3000]
function bid(prev: View, v: View): Line {
  const l = v.lot!, team = l.leader!, who = SHORT[team], amt = spokenMoney(l.price), key = `${l.no}/${l.bidCount}`, brief = `${who}, ${amt}.`
  const teams = v.log.filter(e => e.lot === l.no && e.kind === 'bid').map(e => e.team!), before = prev.lot?.no === l.no ? prev.lot.price : 0, mark = MARKS.findLast(m => before < m && l.price >= m), last4 = l.bids.slice(-4).map(b => b.team), duel = new Set(last4)
  const text = l.bidCount === 1 ? pick(key, `${who} open the bidding at ${amt}.`, `${who} get us started at ${amt}.`, `First bid from ${who}, ${amt}.`)
    : mark ? pick(key, `We are past ${spokenMoney(mark)}! ${who} bid ${amt}.`, `${who} take it to ${amt}. This is getting serious.`)
    : teams.filter(t => t === team).length === 1 ? pick(key, `${who} join in at ${amt}.`, `A new bidder. ${who}, ${amt}.`, `Here come ${who}, ${amt}.`)
    : last4.length === 4 && duel.size === 2 && l.bidCount % 5 === 0 ? `It is ${[...duel].map(t => SHORT[t]).join(' against ')}. ${who} lead at ${amt}.`
    : pick(key, `${who}, ${amt}.`, `${amt}, from ${who}.`, `${who} go to ${amt}.`, `${who} again, ${amt}.`)
  return { kind: 'bid', text, brief }
}
function result(v: View, c: Cast): Line {
  const r = v.last!, p = c.info[r.pid]!
  if (r.outcome === 'UNSOLD') return { kind: 'result', text: pick('u' + r.lot, `No takers. ${p.name} goes unsold.`, `${p.name} is unsold.`), brief: `${p.name}, unsold.` }
  const x = r.price / p.base, extra = x >= 10 ? ` That is ${Math.floor(x)} times the base price!` : r.price === p.base ? ' At base price.' : ''
  return { kind: 'result', text: `Sold! ${p.name} goes to ${c.names[r.team!]} for ${spokenMoney(r.price)}.${extra}`, brief: `${p.name}, sold to ${SHORT[r.team!]}, ${spokenMoney(r.price)}.` }
}

/** Lines for the step from one view to the next. Several bids between two views become one line for the latest price. */
export function commentate(prev: View | null, v: View, c: Cast): Line[] {
  const out: Line[] = [], l = v.lot, fresh = !!l && prev?.lot?.no !== l.no
  if (v.core.phase === 'open' && l) {
    if (prev && v.accel.stage === 'live' && prev.accel.stage !== 'live') out.push({ kind: 'event', text: 'The acceleration round is under way.' })
    if (fresh) out.push(intro(v, c))
    if (l.leader && l.bidCount > (fresh ? 0 : prev!.lot!.bidCount)) out.push(bid(prev ?? v, v))
    else if (!fresh) {
      const seen = prev!.log.at(-1)?.n ?? 0, bidders = new Set(v.log.filter(e => e.lot === l.no && e.kind === 'bid').map(e => e.team))
      // Teams that never bid leave quietly unless a person made the call.
      const gone = v.log.filter(e => e.n > seen && e.lot === l.no && e.kind === 'pass' && (bidders.has(e.team) || v.teams[e.team!].controller === 'human')).map(e => SHORT[e.team!])
      if (gone.length) out.push({ kind: 'pass', text: `${gone.join(' and ')} ${pick('p' + l.no + gone[0], 'are out.', 'step away.', 'pass.')}` })
    }
  }
  if (v.last && (prev?.last?.lot !== v.last.lot || prev.last.outcome !== v.last.outcome)) out.push(result(v, c))
  if (prev && prev.core.phase !== v.core.phase) {
    if (v.core.phase === 'prep') out.push({ kind: 'event', text: 'The regular sets are paused. Franchises can now nominate players for the acceleration round.' })
    if (v.core.phase === 'ended') out.push({ kind: 'event', text: 'That brings the auction to a close.' })
  }
  return out
}
/** Closing calls. Short countdowns skip them because the bidding would be over before they were spoken. */
export function warning(v: View, second: number): Line | null {
  const l = v.lot
  if (!l || v.core.phase !== 'open' || v.core.paused || l.total < 15_000) return null
  if (second === 10) return { kind: 'warn', text: l.leader ? `Going once. ${SHORT[l.leader]}, ${spokenMoney(l.price)}.` : `Any takers at ${spokenMoney(l.price)}?` }
  if (second === 5) return { kind: 'warn', text: l.leader ? 'Going twice.' : 'Last chance for an opening bid.' }
  return null
}
