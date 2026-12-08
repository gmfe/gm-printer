import React from 'react'
import _ from 'lodash'
import {
  getDataKey,
  isMultiTable,
  formatSumWithPrecision,
  getHighPrecisionField,
  extractSumField,
  templateSumResult
} from '../util'
import Big from 'big.js'
import { observer } from 'mobx-react'
import { get } from 'mobx'
import i18next from '../../locales'

/**
 * 每列统计
 * @param key
 * @param dataList
 * @param summaryFieldsResultToNumber 需要转换为数字的汇总字段
 * @param formatter 精度格式化函数，由 stationv2 传入 AmountPrecisionUtil(precision_control)
 * @param highPrecisionMapping 高精度字段映射，优先用高精度字段求和
 * @param isRoundFirst 站点配置「先舍入再合计」，为 true 时逐行先格式化再累加
 * @returns {*|string}
 */
const sumCol = (
  key,
  dataList,
  summaryFieldsResultToNumber = [],
  formatter,
  highPrecisionMapping,
  isRoundFirst
) => {
  let result
  try {
    // 优先使用高精度字段求和
    const sumKey = getHighPrecisionField(key, highPrecisionMapping)
    const sum = dataList.reduce((acc, item) => {
      let val = item[sumKey] ?? item._origin?.[sumKey] ?? 0
      // 先舍入再合计：与 calculateDiySummary（每页合计/整单合计）口径一致；
      // 非数值（如脱敏 '***'）不进 formatter，保留 plus 抛错 -> catch 显示空的旧语义
      if (isRoundFirst && formatter && Number.isFinite(Number(val))) {
        val = formatter(val).toFixed()
      }
      return acc.plus(val)
    }, Big(0))
    result = formatSumWithPrecision(sum, formatter)

    if (summaryFieldsResultToNumber.includes(key)) {
      result = Number(result)
    }
  } catch (e) {
    result = ''
  }
  return result
}

// 最新每页合计
const PageSummary = props => {
  const {
    config,
    config: { dataKey, arrange, columns },
    range,
    printerStore
  } = props

  const _dataKey = getDataKey(dataKey, arrange)

  const summaryConfig = get(config, 'summaryConfig')

  if (
    summaryConfig?.pageSummaryShow &&
    printerStore.ready &&
    !isMultiTable(_dataKey)
  ) {
    const tableData = printerStore.data._table[_dataKey] || []
    const currentPageTableData = tableData.slice(range.begin, range.end)

    // 需要转换为数字的汇总字段
    let summaryFieldsResultToNumber =
      printerStore.config?.summaryFieldsResultToNumber
    if (summaryFieldsResultToNumber) {
      summaryFieldsResultToNumber = summaryFieldsResultToNumber.map(item =>
        extractSumField(item)
      )
    }
    const formatter = printerStore.config?.payAmountFormatter
    const highPrecisionMapping = printerStore.config?.highPrecisionFieldMapping
    // 与 calculateDiySummary 取法一致：站点配置「先舍入再合计」
    const isRoundFirst =
      printerStore.data._origin?.precision_control?.is_round_first === true

    const summaryKeys = summaryConfig.summaryColumns.map(text =>
      extractSumField(text)
    )

    return (
      <tr>
        {_.map(columns, (col, index) => {
          let html
          // 第一列
          if (index === 0) {
            html = i18next.t('合计')
          } else {
            const key = extractSumField(col.text)
            if (key && summaryKeys.includes(key)) {
              const sum = sumCol(
                key,
                currentPageTableData,
                summaryFieldsResultToNumber,
                formatter,
                highPrecisionMapping,
                isRoundFirst
              )
              html = templateSumResult(col.text, sum, key)
            } else {
              html = ' '
            }
          }

          return (
            <td
              style={summaryConfig.style}
              colSpan={1}
              key={index}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          )
        })}
      </tr>
    )
  } else {
    return null
  }
}

export default observer(PageSummary)
