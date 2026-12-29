import { GlassSelect as LiquidSelect, type GlassSelectProps } from '../liquid-glass/glass-select'

type Props = Pick<GlassSelectProps, 'label' | 'options'> & {
  value: string
  onChange: (value: string) => void
}

export function GlassSelect({ label, options, value, onChange }: Props) {
  return (
    <LiquidSelect
      className="app-select"
      label={label}
      options={options}
      value={value}
      onValueChange={next => { if (next !== null) onChange(next) }}
      search={options.length > 10 ? 'Поиск' : undefined}
      empty="Совпадений нет"
      tempo="quick"
    />
  )
}
