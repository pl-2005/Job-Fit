/* From Uiverse.io by SmookyDev - https://uiverse.io/SmookyDev/dull-wasp-37
   MIT License, Copyright (c) SmookyDev (SMOOKY DEV) */
import type { CSSProperties } from 'react'
import { Button, theme } from 'antd'
import './company-filter.css'

type FilterButtonProps = {
  selected: boolean
  label: string
  count: number
  onClick: () => void
  /** all 使用渐变滑入样式，company 使用小色块扩散样式。 */
  variant?: 'all' | 'company'
}

/**
 * 公司与职位页的整行筛选按钮：全部职位和单家公司共用同一高度与按钮样式。
 * company 悬停时由公司名前的小色块扩散出底色，all 悬停时渐变从左侧滑入，
 * 两段动画分别改自 Uiverse 示例并适配主题色。
 */
export function FilterButton({ selected, label, count, onClick, variant = 'company' }: FilterButtonProps) {
  const { token } = theme.useToken()
  const all = variant === 'all'
  const fill = selected ? token.colorPrimaryHover : token.colorPrimaryBgHover
  const classes = ['company-filter-button', all && 'is-all', selected && 'is-selected'].filter(Boolean).join(' ')
  return <Button block type={all ? 'text' : selected ? 'primary' : 'default'} aria-pressed={selected}
    title={label} onClick={onClick} className={classes}
    style={{
      '--company-filter-fill': fill,
      '--company-filter-dot': selected ? token.colorTextLightSolid : token.colorPrimary,
      '--company-filter-count': selected ? token.colorTextLightSolid : token.colorTextSecondary,
      '--company-filter-bg': token.colorBgContainer,
      '--company-filter-text': token.colorText,
      '--company-filter-text-solid': token.colorTextLightSolid,
      '--company-filter-hover-text': token.colorPrimaryText,
      '--company-filter-shadow': token.boxShadowSecondary,
      '--company-filter-shadow-hover': token.boxShadow,
      '--company-filter-gradient-from': token.colorPrimary,
      '--company-filter-gradient-to': token.colorPrimaryHover,
    } as CSSProperties}>
    <span className="company-filter-content">
      <span className="company-filter-leading">
        <span className="company-filter-dot" />
        <span className="company-filter-label">{label}</span>
      </span>
      <span className="company-filter-count">{count}</span>
    </span>
  </Button>
}
