import { describe, expect, it } from 'vitest'
import { cloudActivityRowToStudentActivity, selectScenarioOption, selectSimpleChoiceResponse, selectSpotErrorSegment } from './studentPlayContract'

describe('selecciones de respuesta', () => {
  it('permite marcar, desmarcar y cambiar una opción simple', () => {
    expect(selectSimpleChoiceResponse('singleChoice', 'a', '')).toEqual({ type: 'singleChoice', value: 'a' })
    expect(selectSimpleChoiceResponse('singleChoice', 'a', 'a')).toEqual({ type: 'singleChoice', value: '' })
    expect(selectSimpleChoiceResponse('trueFalse', 'Verdadero', 'Falso')).toEqual({ type: 'trueFalse', value: 'Verdadero' })
  })

  it('permite retirar el segmento señalado y la decisión de una etapa', () => {
    expect(selectSpotErrorSegment({ id: 's1' }, 's1')).toBe('')
    expect(selectSpotErrorSegment({ id: 's1' }, '')).toBe('s1')
    const selected = selectScenarioOption({}, 'stage-1', { id: 'option-1' })
    expect(selectScenarioOption(selected, 'stage-1', { id: 'option-1' })).toEqual({})
  })

  it('conserva metadatos de reparación al hidratar actividades desde Supabase', () => {
    const repairedRow = cloudActivityRowToStudentActivity({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      type: 'spotError',
      title: 'Historia · Detección del Error',
      topic: 'Historia',
      prompt: 'Detecta el error',
      options: [],
      answer: '',
      feedback: '',
      status: 'pending',
      details: {
        _importRepair: {
          needsRepair: true,
          repairReason: 'Debe existir exactamente 1 fragmento con error.',
          rawImport: { type: 'spotError', segments: [] },
        },
      },
    })
    expect(repairedRow.needsRepair).toBe(true)
    expect(repairedRow.repairReason).toBe('Debe existir exactamente 1 fragmento con error.')
    expect(repairedRow.rawImport).toEqual({ type: 'spotError', segments: [] })

    const cleanRow = cloudActivityRowToStudentActivity({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      type: 'trueFalse',
      title: 'Historia · Falso/Verdadero',
      topic: 'Historia',
      prompt: 'Afirmación',
      options: ['Verdadero', 'Falso'],
      answer: 'Verdadero',
      feedback: 'Pista',
      status: 'published',
      details: {},
    })
    expect(cleanRow.needsRepair).toBeUndefined()
  })
})
