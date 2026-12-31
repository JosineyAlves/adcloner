'use client'

import { useState, useRef, useEffect } from 'react'
import { DollarSign, Check, X, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { formatMoneyValue } from '@/lib/display-currency'

interface BudgetEditorProps {
  id: string
  currentBudget: number // Já vem no valor bruto retornado pela Meta (sem conversão — ver seção 25)
  budgetType: 'daily' | 'lifetime'
  onUpdate: (id: string, budget: number, budgetType: 'daily' | 'lifetime') => Promise<void>
  disabled?: boolean
  currency?: string
  // Valor aproximado na moeda de exibição (só para o tooltip; o valor editável é sempre o nativo)
  approxLabel?: string
  minValue?: number
  maxValue?: number
  isCBO?: boolean
  level?: 'campaign' | 'adset'
}

export default function BudgetEditor({
  id,
  currentBudget, // Já no valor bruto, sem conversão
  budgetType,
  onUpdate,
  disabled = false,
  currency: currencyProp = 'USD',
  approxLabel,
  minValue = 0.01, // $0.01 (1 centavo)
  maxValue = 1000000,
  isCBO = false,
  level = 'campaign'
}: BudgetEditorProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [budget, setBudget] = useState(currentBudget.toString())
  const [isUpdating, setIsUpdating] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // Formatar valor para exibição — padrão USD/en-US do app inteiro (ver seção 25), sem conversão.
  const currency = (currencyProp || 'USD').toUpperCase()
  const formatCurrency = (value: number) => formatMoneyValue(value, currency)

  // Converter valor de entrada (sem conversão de moeda)
  const parseToReais = (value: string) => {
    const cleanValue = value.replace(/[^\d,.-]/g, '')
    const numericValue = parseFloat(cleanValue.replace(',', '.'))
    return Math.round(numericValue * 100) / 100
  }

  // Converter valor bruto para o formato do campo de entrada (padrão americano: ponto decimal)
  const parseFromReais = (reais: number) => {
    return reais.toFixed(2)
  }

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [isEditing])

  useEffect(() => {
    setBudget(parseFromReais(currentBudget))
  }, [currentBudget])

  const handleStartEdit = () => {
    if (disabled) return
    
    if (level === 'campaign' && !isCBO) {
      toast.error('Esta campanha não usa CBO. Edite o orçamento no nível do Conjunto de Anúncios.')
      return
    }
    
    if (level === 'adset' && isCBO) {
      toast.error('Esta campanha usa CBO. Edite o orçamento no nível da Campanha.')
      return
    }
    
    setIsEditing(true)
    setBudget(parseFromReais(currentBudget))
  }

  const handleCancel = () => {
    setIsEditing(false)
    setBudget(parseFromReais(currentBudget))
  }

  const handleSave = async () => {
    if (disabled || isUpdating) return

    const numericBudget = parseToReais(budget)
    
    if (isNaN(numericBudget) || numericBudget < minValue) {
      toast.error(`Valor mínimo: ${formatCurrency(minValue)}`)
      return
    }

    if (numericBudget > maxValue) {
      toast.error(`Valor máximo: ${formatCurrency(maxValue)}`)
      return
    }

    if (numericBudget === currentBudget) {
      setIsEditing(false)
      return
    }

    setIsUpdating(true)
    try {
      await onUpdate(id, numericBudget, budgetType)
      toast.success(`Orçamento ${budgetType === 'daily' ? 'diário' : 'total'} atualizado para ${formatCurrency(numericBudget)}`)
      setIsEditing(false)
    } catch (error: any) {
      console.error('Erro ao atualizar orçamento:', error)
      
      const errorMessage = error?.message || error?.error || 'Erro ao atualizar orçamento'
      toast.error(errorMessage)
      
      setBudget(parseFromReais(currentBudget))
    } finally {
      setIsUpdating(false)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSave()
    } else if (e.key === 'Escape') {
      handleCancel()
    }
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let value = e.target.value
    
    value = value.replace(/[^\d,.-]/g, '')
    
    const hasComma = value.includes(',')
    const hasDot = value.includes('.')
    
    if (hasComma && hasDot) {
      value = value.replace(/[.,]/g, (match, offset) => {
        return offset === value.lastIndexOf(match) ? match : ''
      })
    }
    
    setBudget(value)
  }

  if (isEditing) {
    return (
      <div className="flex items-center space-x-2 min-w-[160px] bg-white dark:bg-gray-800 border border-blue-300 dark:border-brand-500/60 rounded-lg shadow-sm">
        <div className="relative flex-1">
          <input
            ref={inputRef}
            type="text"
            value={budget}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            className="w-full px-3 py-2 text-sm border-0 rounded-lg bg-transparent text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-0"
            placeholder="0.00"
            disabled={isUpdating}
          />
        </div>
        
        <div className="flex items-center space-x-1 pr-2">
          <span className="text-xs text-gray-500 font-medium">
            {budgetType === 'daily' ? 'Diário' : 'Total'}
          </span>
          
          <div className="flex items-center space-x-1">
            <button
              onClick={handleSave}
              disabled={isUpdating}
              className="p-1 text-green-600 hover:text-green-700 hover:bg-green-50 dark:text-green-400 dark:hover:text-green-300 dark:hover:bg-green-500/10 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              title="Salvar"
            >
              {isUpdating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
            </button>
            
            <button
              onClick={handleCancel}
              disabled={isUpdating}
              className="p-1 text-gray-400 hover:text-gray-600 hover:bg-gray-50 dark:hover:text-gray-200 dark:hover:bg-white/5 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              title="Cancelar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    )
  }

  const canEdit = !disabled && (
    (level === 'campaign' && isCBO) || 
    (level === 'adset' && !isCBO)
  )

  // Orçamento não se aplica a este nível — campanha sem CBO não tem orçamento próprio (mora nos
  // conjuntos) e conjunto de campanha com CBO idem (mora na campanha). Antes mostrava "$0.00", que
  // parecia um valor real zerado; "N/A" deixa claro que o campo simplesmente não existe aqui.
  const isNotApplicable = !disabled && (
    (level === 'campaign' && !isCBO) ||
    (level === 'adset' && isCBO)
  )

  const getTooltipMessage = () => {
    if (disabled) return 'Orçamento não pode ser editado'
    if (isNotApplicable) {
      return level === 'campaign'
        ? 'Esta campanha não usa CBO — o orçamento é definido em cada Conjunto de Anúncios'
        : 'Esta campanha usa CBO — o orçamento é definido no nível da Campanha'
    }
    return `Clique para editar orçamento ${budgetType === 'daily' ? 'diário' : 'total'}`
  }

  return (
    <div 
      className={`flex items-center space-x-2 min-w-[140px] rounded px-3 py-0 transition-all duration-200 ${
        canEdit 
          ? 'cursor-pointer group border border-transparent hover:bg-blue-50 hover:border-blue-200 hover:shadow-sm dark:hover:bg-white/5 dark:hover:border-gray-600 dark:hover:shadow-none' 
          : 'cursor-not-allowed opacity-60'
      }`}
      onClick={handleStartEdit}
      title={[getTooltipMessage(), approxLabel ? `Exibido como ${approxLabel}` : ''].filter(Boolean).join(' · ')}
    >
      <div className="flex items-center space-x-2 flex-1">
        {isNotApplicable ? (
          <span className="text-sm font-medium text-gray-400 dark:text-gray-500">N/A</span>
        ) : (
          <>
            <span className="text-sm font-medium text-gray-900 dark:text-white">
              {formatCurrency(currentBudget)}
            </span>
            <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">
              {budgetType === 'daily' ? 'Diário' : 'Total'}
            </span>
          </>
        )}
        {canEdit && (
          <div className="w-1 h-1 bg-gray-300 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"></div>
        )}
      </div>
      
      {canEdit && (
        <div className="opacity-0 group-hover:opacity-100 transition-opacity">
          <div className="w-4 h-4 text-gray-400 hover:text-blue-600 dark:text-gray-400 dark:hover:text-brand-500">
            <svg viewBox="0 0 16 16" fill="currentColor">
              <path d="M12.146.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .708L5.707 13.5a.5.5 0 0 1-.5.5H2a.5.5 0 0 1-.5-.5v-3.207a.5.5 0 0 1 .146-.353L12.146.146zM1.5 10.5V13h2.5L12.5 4.5 10 2 1.5 10.5z"/>
            </svg>
          </div>
        </div>
      )}
      
    </div>
  )
}