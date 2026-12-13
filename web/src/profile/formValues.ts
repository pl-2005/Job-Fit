import type { Fields } from './model'

export type ItemValues = Omit<Fields, 'facts'> & { facts?: string }

export function normalize({ facts, ...values }: ItemValues): Fields {
  const data = Object.fromEntries(Object.entries(values).filter(([, value]) =>
    value != null && !(typeof value === 'string' && !value.trim())))
  return { ...data, facts: facts?.split('\n').map(s => s.trim()).filter(Boolean) }
}
