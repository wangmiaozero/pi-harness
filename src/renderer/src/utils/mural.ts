import {
  muralKeys,
  muralRanges,
  muralSwitches,
  type Mural,
  type MuralEdits,
  type MuralRange,
  type MuralSwitch
} from '@shared/market/mural'

export function muralOptions(config: Mural, id: string, edits?: MuralEdits) {
  const preset = config.presets[id]!
  const values = {} as Record<MuralRange, number>
  for (const k of muralKeys) values[k] = edits?.values?.[k] ?? preset.values[k] ?? muralRanges[k][2]
  const switches = {} as Record<MuralSwitch, boolean>
  for (const k of muralSwitches)
    switches[k] =
      edits?.switches?.[k] ??
      preset.switches[k] ??
      !['night', 'static', 'reduce', 'focus'].includes(k)
  const line = edits?.line ?? -1
  const quote = config.lines[line]
  return {
    ...preset,
    ...edits,
    switches,
    values,
    line: quote ? line : -1,
    quote,
    ink: edits?.ink ?? (switches.night ? '#ffda82' : '#9b170d'),
    trim: edits?.trim ?? (switches.night ? '#37151b' : '#fff1c3'),
    finish: edits?.finish ?? 'stone',
    font: edits?.font ?? 'serif'
  }
}
export type MuralOptions = ReturnType<typeof muralOptions>

export function muralStyle(p: MuralOptions, texture: boolean, visible: boolean) {
  const { values: v, switches: s } = p
  const passage = (20 * 100) / v.velocity
  const period = passage + v.interval
  const flagOpacity = s.flag && !s.focus ? (v.flagOpacity * v.strength) / 10000 : 0
  const style: Record<string, string> = {
    '--m-ink': p.ink,
    '--m-trim': p.trim,
    '--m-font': {
      serif: '"Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", serif',
      kai: '"Kaiti SC", "KaiTi", "STKaiti", cursive',
      sans: 'system-ui, sans-serif'
    }[p.font],
    '--m-pass': String(passage),
    '--m-period': String(period),
    '--m-end': (passage / period) * 100 + '%',
    '--m-rule': s.border ? '#d8ab53' : 'transparent',
    '--m-header-flag': !flagOpacity
      ? 'none'
      : flagOpacity === 1
        ? 'var(--market-skin-flag)'
        : `-webkit-cross-fade(linear-gradient(transparent,transparent), var(--market-skin-flag), ${flagOpacity})`,
    '--m-star': s.stars ? 'inline-block' : 'none',
    '--sidebar-flower': s.flowers && !s.focus ? 'var(--market-skin-flowers)' : 'none',
    '--sidebar-wheat': s.wheat && !s.focus ? 'var(--market-skin-wheat)' : 'none',
    '--sidebar-plum': s.plum && !s.focus ? 'var(--market-skin-plum)' : 'none',
    '--m-left': visible && s.left && !s.focus ? 'block' : 'none',
    '--m-grain-image': texture ? 'var(--market-skin-paper)' : 'none',
    '--m-wash': v.tint < 0 ? '#407fcb' : '#ed9426',
    '--m-filter':
      v.brightness === 100 && v.saturation === 100
        ? 'none'
        : 'brightness(' + v.brightness + '%) saturate(' + v.saturation + '%)'
  }
  for (const key of muralKeys) style['--m-' + key] = String(v[key] / 100)
  return style
}
