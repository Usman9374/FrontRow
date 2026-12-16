import { useId } from 'react'
import { useRovingFocus } from './useRovingFocus'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
}

/**
 * A single-choice segmented control (radiogroup). Returns props to spread; the styled
 * component decides how a segment looks. Arrow keys move and select, like iOS.
 */
export function useSegmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
  label: string
}) {
  const id = useId()
  const onKeyDown = useRovingFocus((i) => onChange(options[i].value))
  return {
    groupProps: { role: 'radiogroup', 'aria-label': label, onKeyDown },
    items: options.map((o) => {
      const selected = o.value === value
      return {
        ...o,
        selected,
        props: {
          id: `${id}-${o.value}`,
          type: 'button' as const,
          role: 'radio',
          'aria-checked': selected,
          tabIndex: selected ? 0 : -1,
          'data-roving': '',
          'data-state': selected ? 'on' : 'off',
          onClick: () => onChange(o.value),
        },
      }
    }),
  }
}
