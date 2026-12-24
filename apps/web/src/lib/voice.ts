import type { Line } from '@auction/engine/commentary'
import { pref } from './platform.ts'

/** Android's web view has no speech engine, so the mobile apps speak through a native plugin. */
type Bridge = { isNativePlatform?: () => boolean; nativePromise?: (p: string, m: string, o?: object) => Promise<unknown> }
const cap = (globalThis as { Capacitor?: Bridge }).Capacitor, native = cap?.isNativePlatform?.() && cap.nativePromise ? cap : null
const synth = typeof speechSynthesis === 'undefined' ? null : speechSynthesis
const RANK: Record<Line['kind'], number> = { pass: 0, bid: 1, warn: 1, intro: 2, event: 2, result: 3 }

class Voice {
  on = pref.get('commentary') === '1'
  private queue: Line[] = []; private now: Line | null = null; private turn = 0; private speed = 1; private fs = new Set<() => void>()
  /** Told when the switch changes, so every toggle on screen agrees. */
  subscribe = (f: () => void) => { this.fs.add(f); return () => { this.fs.delete(f) } }
  get silent() { return !native && (!synth || (this.checked && !synth.getVoices().length)) }
  private checked = false
  constructor() {
    if (!synth) return
    synth.getVoices(); setTimeout(() => { this.checked = true; for (const f of this.fs) f() }, 2500)
    synth.addEventListener?.('voiceschanged', () => { for (const f of this.fs) f() })
    // iPhones only allow speech that began with a tap, so a remembered "on" is unlocked by the first one.
    addEventListener('pointerdown', () => { if (this.on && !this.now) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u) } }, { once: true })
  }
  set(v: boolean) { this.on = v; pref.set('commentary', v ? '1' : null); if (v) this.say([{ kind: 'event', text: 'Commentary on.' }], 1); else this.stop(); for (const f of this.fs) f() }
  /** Live first: a newer price replaces one still waiting, and a result or new player cuts off stale bid talk. */
  say(lines: Line[], speed: number) {
    this.speed = speed
    if (!this.on || speed > 4) return
    for (const l of lines) {
      const r = RANK[l.kind]
      this.queue = this.queue.filter(q => RANK[q.kind] > r || (r >= 2 && q.kind !== 'bid' && q.kind !== 'pass' && q.kind !== 'warn' && q.kind !== l.kind))
      if (l.kind === 'pass' && (this.now || this.queue.length)) continue
      this.queue.push(l)
      if (this.now && (r >= 2 ? RANK[this.now.kind] < 2 || (l.kind === 'result' && this.now.kind === 'intro') || (l.kind === 'intro' && this.now.kind === 'intro') : false)) this.cut()
    }
    this.next()
  }
  stop() { this.queue = []; this.cut() }
  private cut() { this.turn++; this.now = null; if (native) void native.nativePromise!('TextToSpeech', 'stop', {}).catch(() => {}); else synth?.cancel() }
  private next() {
    if (this.now || !this.queue.length) return
    const l = (this.now = this.queue.shift()!), turn = ++this.turn, text = this.speed > 1 && l.brief ? l.brief : l.text, rate = (l.kind === 'bid' ? 1.12 : 1.02) * (this.speed > 1 ? 1.25 : 1)
    const done = () => { if (turn !== this.turn) return; clearTimeout(guard); this.now = null; this.next() }
    const guard = setTimeout(() => { if (turn === this.turn) { this.cut(); this.next() } }, 3000 + text.length * 110) // some browsers never report the end
    if (native) { native.nativePromise!('TextToSpeech', 'speak', { text, lang: 'en-IN', rate, pitch: 1, volume: 1, category: 'ambient', queueStrategy: 0 }).then(done, done); return }
    if (!synth) return done()
    const u = new SpeechSynthesisUtterance(text), vs = synth.getVoices(), v = ['en-IN', 'en-GB', 'en'].map(c => vs.find(x => x.lang.replace('_', '-').startsWith(c))).find(Boolean)
    if (v) u.voice = v
    u.lang = v?.lang ?? 'en-IN'; u.rate = rate; u.pitch = l.kind === 'result' ? 1.1 : 1; u.onend = done; u.onerror = done
    synth.speak(u)
  }
}
export const voice = new Voice()
