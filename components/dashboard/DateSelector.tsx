'use client'

import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronLeft, ChevronRight, X, Calendar as CalendarIcon } from 'lucide-react'
import { format, parseISO, isValid, addDays, startOfDay, isBefore } from 'date-fns'
import Calendar from './Calendar'
import { useFloatingPosition } from '@/components/ui/useFloatingPosition'

export interface DatePreset {
  value: string
  label: string
  description?: string
}

export interface DateRange {
  since: string
  until: string
}

interface DateSelectorProps {
  datePreset: string
  customRange?: DateRange
  onDatePresetChange: (preset: string) => void
  onCustomRangeChange?: (range: DateRange) => void
}

const FACEBOOK_DATE_PRESETS: DatePreset[] = [
  {
    value: 'today',
    label: 'Hoje',
    description: 'Dados de hoje'
  },
  {
    value: 'yesterday',
    label: 'Ontem',
    description: 'Dados de ontem'
  },
  {
    value: 'last_7d',
    label: 'Últimos 7 dias',
    description: 'Últimos 7 dias'
  },
  {
    value: 'last_14d',
    label: 'Últimos 14 dias',
    description: 'Últimos 14 dias'
  },
  {
    value: 'last_28d',
    label: 'Últimos 28 dias',
    description: 'Últimos 28 dias'
  },
  {
    value: 'last_30d',
    label: 'Últimos 30 dias',
    description: 'Últimos 30 dias'
  },
  {
    // 'this_week_mon_sun' NÃO é um valor válido de `date_preset` na Graph API — só existe pra
    // semanas JÁ FECHADAS (ver 'last_week_mon_sun' abaixo, que É válido). Pra semana atual a Meta
    // só oferece até hoje (não dá pra "fechar" a semana com dias que ainda não aconteceram):
    // os únicos valores aceitos são 'this_week_mon_today' e 'this_week_sun_today'. Usar o sufixo
    // errado aqui quebrava esse filtro com erro (#100) da Graph API.
    value: 'this_week_mon_today',
    label: 'Esta semana',
    description: 'De segunda-feira até hoje'
  },
  {
    value: 'last_week_mon_sun',
    label: 'Semana passada',
    description: 'De segunda a domingo da semana passada'
  },
  {
    value: 'this_month',
    label: 'Este mês',
    description: 'Do dia 1 ao último dia do mês atual'
  },
  {
    value: 'last_month',
    label: 'Mês passado',
    description: 'Do dia 1 ao último dia do mês passado'
  },
  {
    value: 'maximum',
    label: 'Máximo',
    description: 'Máximo de dados disponíveis'
  },
  {
    value: 'custom',
    label: 'Personalizado',
    description: 'Selecione um período personalizado'
  }
]

export default function DateSelector({
  datePreset,
  customRange,
  onDatePresetChange,
  onCustomRangeChange
}: DateSelectorProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [showCustomRange, setShowCustomRange] = useState(false)
  const [dropdownPosition, setDropdownPosition] = useState<'bottom' | 'top'>('bottom')
  const [dropdownAlignment, setDropdownAlignment] = useState<'left' | 'right'>('left')
  const [isMobile, setIsMobile] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const [tempCustomRange, setTempCustomRange] = useState<DateRange>({
    since: customRange?.since || '',
    until: customRange?.until || ''
  })

  // Campo de calendário customizado aberto ('since'/'until'/none) — substitui o date picker
  // nativo do navegador, que não pode ser restilizado com a cor de marca. Os calendários são
  // renderizados via portal (ver useFloatingPosition) para não serem cortados pelo
  // overflow-y-auto do dropdown de período nem limitados pela largura de 320px do dropdown —
  // problema visto quando a implementação inicial usava position:absolute dentro do dropdown.
  const [openField, setOpenField] = useState<'since' | 'until' | null>(null)
  const [calendarsMounted, setCalendarsMounted] = useState(false)
  const customRangeRef = useRef<HTMLDivElement>(null)
  const sinceButtonRef = useRef<HTMLButtonElement>(null)
  const untilButtonRef = useRef<HTMLButtonElement>(null)
  const sincePopoverRef = useRef<HTMLDivElement>(null)
  const untilPopoverRef = useRef<HTMLDivElement>(null)

  useEffect(() => setCalendarsMounted(true), [])

  const sincePosition = useFloatingPosition(sinceButtonRef, openField === 'since', 288, 360)
  const untilPosition = useFloatingPosition(untilButtonRef, openField === 'until', 288, 360)

  // Fecha o calendário aberto ao clicar fora dele (considerando que o popover em si vive fora
  // de customRangeRef, pois é renderizado via portal em document.body).
  useEffect(() => {
    if (!openField) return
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node
      const insideContainer = customRangeRef.current?.contains(target)
      const insideSincePopover = sincePopoverRef.current?.contains(target)
      const insideUntilPopover = untilPopoverRef.current?.contains(target)
      if (!insideContainer && !insideSincePopover && !insideUntilPopover) {
        setOpenField(null)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [openField])

  const selectedPreset = FACEBOOK_DATE_PRESETS.find(p => p.value === datePreset)

  // Setas de dia a dia (← dia anterior / → dia seguinte): só aparecem quando o período ativo é UM
  // dia — "Hoje", "Ontem" ou um personalizado com início = fim. A partir daí cada clique aplica
  // um período personalizado de um dia só (e volta ao preset "Hoje" ao chegar em hoje).
  const today = startOfDay(new Date())
  const singleDay: Date | null = (() => {
    if (datePreset === 'today') return today
    if (datePreset === 'yesterday') return addDays(today, -1)
    if (datePreset === 'custom' && customRange?.since && customRange.since === customRange.until) {
      const d = parseISO(customRange.since)
      return isValid(d) ? startOfDay(d) : null
    }
    return null
  })()
  const canStepDays = !!onCustomRangeChange && singleDay !== null
  const canGoNext = singleDay !== null && isBefore(singleDay, today)

  const stepDay = (delta: number) => {
    if (!onCustomRangeChange || !singleDay) return
    const target = addDays(singleDay, delta)
    if (delta > 0 && target.getTime() > today.getTime()) return
    setIsOpen(false)
    setShowCustomRange(false)
    setOpenField(null)
    if (target.getTime() === today.getTime()) {
      onDatePresetChange('today')
      return
    }
    const iso = format(target, 'yyyy-MM-dd')
    const range = { since: iso, until: iso }
    setTempCustomRange(range)
    // Mesma ordem do "Aplicar": 'custom' como período ativo + o range, para nunca haver um estado
    // intermediário com datePreset 'custom' e sem customRange.
    onDatePresetChange('custom')
    onCustomRangeChange(range)
  }

  // Rótulo do botão: no período personalizado mostra as datas (um dia ou intervalo) em vez de
  // só "Personalizado", para dar pra ver qual dia está sendo exibido ao usar as setas.
  const triggerLabel = (() => {
    if (datePreset === 'custom' && customRange?.since && customRange?.until) {
      const a = parseISO(customRange.since)
      const b = parseISO(customRange.until)
      if (isValid(a) && isValid(b)) {
        return customRange.since === customRange.until
          ? format(a, 'dd/MM/yyyy')
          : `${format(a, 'dd/MM/yy')} – ${format(b, 'dd/MM/yy')}`
      }
    }
    return selectedPreset?.label || 'Selecionar período'
  })()

  // Detectar se é mobile e recalcular posição
  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 640)
    }
    
    const recalculatePosition = () => {
      if (isOpen) {
        // Recalcular posição quando a janela for redimensionada
        const containerRect = containerRef.current?.getBoundingClientRect()
        if (containerRect) {
          const dropdownHeight = 400
          const dropdownWidth = 320
          const viewportHeight = window.innerHeight
          const viewportWidth = window.innerWidth
          
          const spaceBelow = viewportHeight - containerRect.bottom
          const spaceAbove = containerRect.top
          const spaceRight = viewportWidth - containerRect.left
          const spaceLeft = containerRect.left
          
          if (!isMobile) {
            if (spaceBelow < dropdownHeight && spaceAbove > spaceBelow) {
              setDropdownPosition('top')
            } else {
              setDropdownPosition('bottom')
            }
            
            if (spaceRight < dropdownWidth && spaceLeft > spaceRight) {
              setDropdownAlignment('right')
            } else {
              setDropdownAlignment('left')
            }
          }
        }
      }
    }
    
    checkMobile()
    window.addEventListener('resize', checkMobile)
    window.addEventListener('resize', recalculatePosition)
    return () => {
      window.removeEventListener('resize', checkMobile)
      window.removeEventListener('resize', recalculatePosition)
    }
  }, [isOpen, isMobile])

  // Calcular posição inicial quando abrir
  useEffect(() => {
    if (isOpen && containerRef.current && !isMobile) {
      const containerRect = containerRef.current.getBoundingClientRect()
      const dropdownHeight = 400
      const dropdownWidth = 320
      const viewportHeight = window.innerHeight
      const viewportWidth = window.innerWidth
      
      const spaceBelow = viewportHeight - containerRect.bottom
      const spaceAbove = containerRect.top
      const spaceRight = viewportWidth - containerRect.left
      const spaceLeft = containerRect.left
      
      if (spaceBelow < dropdownHeight && spaceAbove > spaceBelow) {
        setDropdownPosition('top')
      } else {
        setDropdownPosition('bottom')
      }
      
      if (spaceRight < dropdownWidth && spaceLeft > spaceRight) {
        setDropdownAlignment('right')
      } else {
        setDropdownAlignment('left')
      }
    }
  }, [isOpen, isMobile])

  const handlePresetSelect = (preset: string) => {
    if (preset === 'custom') {
      // Não avisa o componente pai ainda (não chama onDatePresetChange) — 'custom' não é um
      // valor válido de `date_preset` da Graph API (ver lib/facebook-batch-api.ts), então só deve
      // virar o período ativo quando o usuário efetivamente aplicar um `since`/`until` válido
      // (handleCustomRangeSave, abaixo). Antes disso, mudar o estado aqui já disparava uma busca
      // automática com `date_preset=custom` e nenhum `time_range` ainda — erro garantido na Meta.
      setShowCustomRange(true)
      return
    }
    setShowCustomRange(false)
    onDatePresetChange(preset)
    setIsOpen(false)
  }

  const handleCustomRangeSave = () => {
    if (onCustomRangeChange && tempCustomRange.since && tempCustomRange.until) {
      // Aplica os dois de uma vez: 'custom' como período ativo + o range em si, para nunca existir
      // um estado intermediário em que datePreset já é 'custom' mas customRange ainda não existe.
      onDatePresetChange('custom')
      onCustomRangeChange(tempCustomRange)
      setIsOpen(false)
      setOpenField(null)
    }
  }

  const handleCustomRangeCancel = () => {
    setTempCustomRange({
      since: customRange?.since || '',
      until: customRange?.until || ''
    })
    setShowCustomRange(false)
    setOpenField(null)
    // Com o fix acima, abrir o editor de período personalizado não muda mais `datePreset` no
    // componente pai (só muda ao clicar "Aplicar") — então cancelar não precisa mais forçar
    // nenhum período de volta, o que já estava selecionado antes continua ativo.
  }

  const arrowClass =
    'flex items-center justify-center px-1.5 py-1.5 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex-shrink-0'

  return (
    <div className="flex items-center gap-1 w-full sm:w-auto">
    {canStepDays && (
      <button type="button" onClick={() => stepDay(-1)} title="Dia anterior" aria-label="Dia anterior" className={arrowClass}>
        <ChevronLeft className="w-4 h-4" />
      </button>
    )}
    <div className="relative flex-1 sm:flex-none min-w-0" ref={containerRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center space-x-2 px-3 py-1.5 sm:px-4 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors w-full sm:w-auto min-w-0"
      >
        <span className="text-sm font-medium text-gray-900 dark:text-white truncate min-w-0">
          {triggerLabel}
        </span>
        <ChevronDown className={`w-4 h-4 text-gray-500 transition-transform flex-shrink-0 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <>
          {/* Overlay para mobile */}
          <div 
            className="fixed inset-0 bg-black bg-opacity-25 z-40 sm:hidden"
            onClick={() => setIsOpen(false)}
          />
          
          <div 
            ref={dropdownRef}
            className={`${
              isMobile 
                ? 'fixed left-2 right-2 bottom-2 top-auto' 
                : 'absolute'
            } w-80 max-w-[calc(100vw-1rem)] sm:max-w-none bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg z-50 ${
              !isMobile && dropdownPosition === 'top' 
                ? 'bottom-full mb-1' 
                : !isMobile 
                ? 'top-full mt-1' 
                : ''
            } ${
              !isMobile && dropdownAlignment === 'right' 
                ? 'right-0' 
                : !isMobile 
                ? 'left-0' 
                : ''
            }`}
          >
            <div className="p-3 sm:p-4 max-h-[70vh] sm:max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                Período de Tempo
              </h3>
              <button
                onClick={() => setIsOpen(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!showCustomRange ? (
              <div className="space-y-1">
                {FACEBOOK_DATE_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    onClick={() => handlePresetSelect(preset.value)}
                    className={`w-full text-left px-3 py-2 rounded-ds-md text-sm transition-colors ${
                      datePreset === preset.value
                        ? 'bg-brand-100 dark:bg-brand-500/10 text-black dark:text-brand-300 font-semibold'
                        : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                    }`}
                  >
                    <div className="font-medium">{preset.label}</div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-4" ref={customRangeRef}>
                <div className="relative">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Data de Início
                  </label>
                  <button
                    ref={sinceButtonRef}
                    type="button"
                    onClick={() => setOpenField(prev => prev === 'since' ? null : 'since')}
                    className={`w-full flex items-center justify-between px-3 py-2 border rounded-ds-md text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white transition-colors ${
                      openField === 'since'
                        ? 'border-brand-500 ring-1 ring-brand-500'
                        : 'border-gray-300 dark:border-gray-600 hover:border-brand-400'
                    }`}
                  >
                    <span className={tempCustomRange.since ? '' : 'text-gray-400'}>
                      {tempCustomRange.since && isValid(parseISO(tempCustomRange.since))
                        ? format(parseISO(tempCustomRange.since), 'dd/MM/yyyy')
                        : 'dd/mm/aaaa'}
                    </span>
                    <CalendarIcon className="w-4 h-4 text-gray-400 flex-shrink-0" />
                  </button>
                  {calendarsMounted && openField === 'since' && createPortal(
                    <div
                      ref={sincePopoverRef}
                      style={{ position: 'fixed', top: sincePosition.top, left: sincePosition.left }}
                      className="z-[100]"
                    >
                      <Calendar
                        selected={tempCustomRange.since && isValid(parseISO(tempCustomRange.since)) ? parseISO(tempCustomRange.since) : null}
                        onSelect={(date) => {
                          setTempCustomRange(prev => ({ ...prev, since: format(date, 'yyyy-MM-dd') }))
                          setOpenField(null)
                        }}
                      />
                    </div>,
                    document.body
                  )}
                </div>
                <div className="relative">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Data de Fim
                  </label>
                  <button
                    ref={untilButtonRef}
                    type="button"
                    onClick={() => setOpenField(prev => prev === 'until' ? null : 'until')}
                    className={`w-full flex items-center justify-between px-3 py-2 border rounded-ds-md text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white transition-colors ${
                      openField === 'until'
                        ? 'border-brand-500 ring-1 ring-brand-500'
                        : 'border-gray-300 dark:border-gray-600 hover:border-brand-400'
                    }`}
                  >
                    <span className={tempCustomRange.until ? '' : 'text-gray-400'}>
                      {tempCustomRange.until && isValid(parseISO(tempCustomRange.until))
                        ? format(parseISO(tempCustomRange.until), 'dd/MM/yyyy')
                        : 'dd/mm/aaaa'}
                    </span>
                    <CalendarIcon className="w-4 h-4 text-gray-400 flex-shrink-0" />
                  </button>
                  {calendarsMounted && openField === 'until' && createPortal(
                    <div
                      ref={untilPopoverRef}
                      style={{ position: 'fixed', top: untilPosition.top, left: untilPosition.left }}
                      className="z-[100]"
                    >
                      <Calendar
                        selected={tempCustomRange.until && isValid(parseISO(tempCustomRange.until)) ? parseISO(tempCustomRange.until) : null}
                        minDate={tempCustomRange.since && isValid(parseISO(tempCustomRange.since)) ? parseISO(tempCustomRange.since) : undefined}
                        onSelect={(date) => {
                          setTempCustomRange(prev => ({ ...prev, until: format(date, 'yyyy-MM-dd') }))
                          setOpenField(null)
                        }}
                      />
                    </div>,
                    document.body
                  )}
                </div>
                <div className="flex space-x-2">
                  <button
                    onClick={handleCustomRangeSave}
                    disabled={!tempCustomRange.since || !tempCustomRange.until}
                    className="flex-1 px-3 py-2 bg-brand-500 text-black text-sm font-medium rounded-ds-md hover:bg-brand-400 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Aplicar
                  </button>
                  <button
                    onClick={handleCustomRangeCancel}
                    className="flex-1 px-3 py-2 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 text-sm font-medium rounded-ds-md hover:bg-gray-300 dark:hover:bg-gray-600"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
        </>
      )}
    </div>
    {canStepDays && (
      <button type="button" onClick={() => stepDay(1)} disabled={!canGoNext} title="Próximo dia" aria-label="Próximo dia" className={arrowClass}>
        <ChevronRight className="w-4 h-4" />
      </button>
    )}
    </div>
  )
} 