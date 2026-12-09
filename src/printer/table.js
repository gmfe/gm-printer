import React from 'react'
import PropTypes from 'prop-types'
import _ from 'lodash'
import {
  dispatchMsg,
  getDataKey,
  getHeight,
  getMultiNumber,
  getTableColumnName,
  getWidth,
  isMultiTable,
  collectGroups
} from '../util'
import { inject, observer } from 'mobx-react'
import classNames from 'classnames'
import { LONG_PRINT, MULTI_SUFFIX } from '../config' // 识别长纸模式，跳过分页重测。
import SpecialTr from './table_special_tr'
import CategoryTr from './table_category_tr'
import SubtotalTr from './table_subtotal_tr'
import PageSummary from './page_summary'
import OverallOrder from './table_overallOrder_tr'
import DiyOverallOrder from './table_diy_overallOrder_tr'
import DiySummary from './table_diy_summary_tr'
// import { toJS } from 'mobx'

const getTdStyle = (width, style = {}) => {
  // 原函数提取共享，测量与输出使用同一套规则。
  const { fontSize } = style // 沿用单元格字体大小计算最小宽度。
  let tdStyle = {} // 未取得测量宽度时，保持原来的空样式。
  let minWidth = 24 // 保留原有的默认最小列宽 24px。

  if (!width) return tdStyle // 首次渲染尚无列宽，不额外约束自动布局。
  if (fontSize) minWidth = _.parseInt(fontSize) * 2 // 保留原有的双字符最小宽度。
  if (width >= 150) {
    // 保留原来的 150px 宽列分支。
    tdStyle = {
      // 宽列沿用最小宽度约束。
      minWidth: width // 以原始实测列宽作为下限。
    } // 宽列继续不设置 width，保留原布局行为。
  } else {
    // 窄列继续使用原有的两项宽度约束。
    tdStyle = {
      // 同时保留最小宽度和测量宽度。
      minWidth, // 使用默认值或按字体计算的下限。
      width // 沿用原始实测宽度，不重新采集列宽。
    } // 保持窄列的原有样式结果。
  } // 两个分支都与提取前的计算规则一致。
  return tdStyle // 返回基础样式，调用方仍可用模板样式覆盖。
} // 测量和最终输出共用此函数，避免两份规则不一致。

// 「列名显示明细字段名」辅助:把明细格式串里的 {{字段}} 替换为字段名,其余字符(用户手输的分隔符等)原样保留
// nameMap 为宿主注入的 {字段: 显示名} 映射(station 把内置字段与自定义字段的显示名一并注入),
// 渲染层只做查表,映射缺失时原样显示占位符名——不在渲染层做业务字段美化,原因有二:
// 1) 采购命名规则(计划采购数量_采购单位 → 计划采购数量(采购单位))是宿主业务知识,由 station 生成 map 时给出;
// 2) 格式串里出现表格列前缀「列.」属异常(该占位符在明细单元格本就取不到值,渲染会露原文),
//    原样展示让异常可见,不在渲染层剥离掩盖
const detailFieldNamesText = (templateText, nameMap) => {
  if (!templateText) return ''
  return String(templateText).replace(
    /{{\s*([^}]+?)\s*}}/g,
    (raw, name) => (nameMap && nameMap[name]) || name
  )
}

@inject('printerStore')
@observer
class Table extends React.Component {
  constructor(props) {
    super(props)
    this.ref = React.createRef()
    this.state = {
      index: null
    }
  }

  componentDidMount() {
    const { name, printerStore } = this.props

    if (!printerStore.ready) {
      const $table = this.ref.current.querySelector('table')
      const tHead = $table.querySelector('thead')
      const ths = tHead.querySelectorAll('th') || []
      const trs = $table.querySelectorAll('tbody tr') || []
      const detailsDiv = $table.querySelectorAll('tr td .b-table-details')
      const widths = _.map(ths, th => getWidth(th)) // 先保存原列宽，最终输出仍使用这份数据。
      // 仅重测多栏分页行高；输出仍使用原始列宽和原有 auto 布局。
      if (
        // 下面的样式补齐仅用于多栏的分页测量 DOM。
        isMultiTable(this.props.config.dataKey) && // 仅双栏、三栏等多栏表格执行。
        printerStore.config.batchPrintConfig !== 2 && // 连续打印跳过此次重测。
        printerStore.config.page.type !== LONG_PRINT // 长纸打印跳过此次重测。
      ) {
        // 只有多栏普通分页进入；单栏沿用原测量流程。
        const columns = this.getColumns() // 获取展开后的列，包含双栏、三栏。
        const applyCellStyle = (cell, index, style = {}) => {
          // 给测量单元格补齐原打印样式。
          _.forEach(getTdStyle(widths[index], style), (value, key) => {
            // 复用原 width/minWidth 规则。
            if (!(key in style)) cell.style[key] = `${value}px` // 保留模板覆盖，数值转 CSS 像素。
          }) // 模板显式设置的属性不会被测量样式覆盖。
        } // 所有单元格都按同一套规则补样式。
        _.forEach(ths, (th, i) => {
          // 按展开后的顺序处理表头。
          applyCellStyle(th, i, columns[i].headStyle) // 让表头测量样式与原输出一致。
        }) // 补齐表头约束，消除换行造成的高度误差。
        _.forEach(
          // 仅处理带测量标记的普通数据单元格。
          $table.querySelectorAll('tbody td[data-column-index]'), // 避开分类、合计和自定义行。
          td => {
            // 使用显式列号，避免多栏和合并单元格导致错位。
            const i = Number(td.dataset.columnIndex) // 将 DOM 属性还原为展开后的列索引。
            applyCellStyle(td, i, columns[i].style) // 正文测量也使用对应列的原样式。
          } // 当前单元格样式补齐完成。
        ) // 完成所有样式写入后，再统一读取下面的高度。
      } // 临时测量样式不会带入最终的分页 DOM。
      printerStore.setHeight(name, getHeight($table))

      printerStore.setTable(name, {
        head: {
          height: getHeight(tHead),
          widths // 保存补样式前的原列宽，避免把重测结果反馈到输出布局。
        },
        body: {
          heights: _.map(trs, tr => getHeight(tr)),
          children: _.map(detailsDiv, div => getHeight(div))
        }
      })
    }
  }

  handleClick = e => {
    const { name } = this.props
    // 用 currentTarget(th 自身)取列 index:开关开启后列头内渲染字段名行 div(需求1058853),
    // 点击/拖拽落在该 div 时 e.target 无 data-index,index 变 undefined 会让选中指向 column.undefined,
    // EditorField.renderTable 解构 computedSelectedInfo 直接崩溃白屏
    const { index } = e.currentTarget.dataset

    dispatchMsg('gm-printer-select', {
      selected: getTableColumnName(name, index)
    })
  }

  handleDragStart = e => {
    const { name } = this.props
    // 同 handleClick:字段名行 div 上发起拖拽时 e.target 无 data-index
    const { index } = e.currentTarget.dataset

    this.setState({
      index
    })

    dispatchMsg('gm-printer-select', {
      selected: getTableColumnName(name, index)
    })
  }

  handleSelectedRegion = () => {
    const { name } = this.props

    dispatchMsg('gm-printer-select-region', { selected: name })
  }

  handleDrop = e => {
    // 同 handleClick:drop 到字段名行 div 上时 e.target 无 data-index
    const { index } = e.currentTarget.dataset

    if (this.state.index !== index) {
      dispatchMsg('gm-printer-table-drag', {
        source: this.state.index,
        target: index
      })
    }
  }

  handleDragOver = e => {
    e.preventDefault()
  }

  getColumns = () => {
    const {
      config: { columns, dataKey }
    } = this.props
    const columns1 = columns.map((val, index) => ({ ...val, index }))
    // 如果是多列表格
    if (isMultiTable(dataKey)) {
      // 多栏商品的第二列有点特殊,都带 _MULTI_SUFFIX 后缀
      let res = columns1
      const colNumber = getMultiNumber(dataKey)
      for (let i = 2; i <= colNumber; i++) {
        const colNum = i > 2 ? i : '' // 栏数
        const columnsI = columns.map((val, index) => {
          const data = {
            ...val,
            index,
            text: val.text.replace(/{{(.*?)}}/g, s => {
              // 再匹配 列.xxx 相关的
              s = s.replace(
                /(列.[\u4e00-\u9fa5]*[0-9A-Za-z_]*[\u4e00-\u9fa5]*[A-Za-z_]*[\u4e00-\u9fa5]*)/g,
                m => m + `${MULTI_SUFFIX}${colNum}`
              )
              return s
            })
            // 以前的正则不能匹配到一个{{ }} 三元运算符中多个模版字符串的情况
            // text: val.text.replace(
            //   // 解释下正则 可读性好差
            //   // < (price\()? > ----  匹配< price( >函数  < ？>代表0-1个
            //   // < [^{{]+ >     ----  除了{{ 的其他值      < + >代表 至少一个
            //   /{{(price\()?列\.([^{{]+)}}/g,
            //   (s, s1, s2) => {
            //     if (s1) {
            //       // 有price函数插进来， 匹配字符串并添加后缀，生成三栏或者双栏数据
            //       // {{price(列.出库金额,1)}} ---》{{price(列.出库金额_MULTI_SUFFIX,1)}}
            //       const _s = s.replace(
            //         /[\u4e00-\u9fa5]+\.[\u4e00-\u9fa5]*[_]?[\u4e00-\u9fa5]*/g,
            //         match => `${match}${MULTI_SUFFIX}${colNum}`
            //       )
            //       return _s
            //     } else {
            //       return `{{列.${s2}${MULTI_SUFFIX}${colNum}}}`
            //     }
            //   }
            // )
          }
          // 多栏商品的明细取 __details_MULTI_SUFFIX
          if (val.specialDetailsKey)
            data.specialDetailsKey =
              val.specialDetailsKey + `${MULTI_SUFFIX}${colNum}`
          return data
        })
        res = res.concat(columnsI)
      }
      return res
    } else {
      return columns1
    }
  }

  renderDefault() {
    let {
      config,
      config: { dataKey, arrange, customerRowHeight = 23 },
      name,
      range,
      pageIndex,
      printerStore,
      isSomeSubtotalTr,
      isLastTablePage
    } = this.props
    // 数据
    dataKey = getDataKey(dataKey, arrange)

    const tableData = printerStore.data._table[dataKey] || []
    // 列
    const columns = this.getColumns()
    // 列宽固定(避免跳页bug)
    const thWidths = printerStore.tablesInfo[name]?.head.widths || []
    // 每页合计在前
    const subtotalTrPageSummary = () => {
      return (
        <>
          <SubtotalTr
            range={range}
            config={config}
            printerStore={printerStore}
            isSomeSubtotalTr={isSomeSubtotalTr}
          />
          <PageSummary {...this.props} />
        </>
      )
    }
    // 合计在前
    const PageSummarySubtotalTr = () => {
      return (
        <>
          <PageSummary {...this.props} />
          <SubtotalTr
            range={range}
            config={config}
            printerStore={printerStore}
            isSomeSubtotalTr={isSomeSubtotalTr}
          />
        </>
      )
    }

    const headText = col => {
      if (dataKey === 'taxRateSales') {
        return col.head === 'custom_field'
          ? tableData?.[0]?.custom_field || ''
          : col.headAlias
      }
      return col.head
    }

    const needDiyCategory = dataKey.includes('categoryDiy')
    const diyCategoryGroups = needDiyCategory
      ? collectGroups(tableData, range)
      : []

    const needDiyTag = config.diyTagSubtotal?.show && dataKey.includes('tagDiy')
    const diyTagGroups = needDiyTag ? collectGroups(tableData, range) : []

    return (
      <table
        style={{
          // td会撑开table的宽度
          tableLayout: 'inherit',
          wordBreak: 'break-all'
        }}
      >
        <thead>
          <tr style={{ height: `${customerRowHeight}px` }}>
            {_.map(columns, (col, i) => (
              <th
                key={i}
                data-index={col.index}
                data-name={getTableColumnName(name, col.index)}
                draggable
                style={{
                  ...getTdStyle(thWidths[i], col.headStyle), // 显式传原列宽，沿用原表头规则。
                  ...col.headStyle
                }}
                className={classNames({
                  active:
                    getTableColumnName(name, col.index) ===
                    printerStore.selected
                })}
                onClick={this.handleClick}
                onDragStart={this.handleDragStart}
                onDrop={this.handleDrop}
                onDragOver={this.handleDragOver}
              >
                {col.isSpecialColumn && config.show_detail_field_name ? (
                  <>
                    {headText(col)}
                    {/* 开关开启(需求1058853):列名保留,下方另起一行显示格式串对应的字段名 */}
                    <div className='gm-printer-detail-field-names'>
                      {detailFieldNamesText(
                        col.text || config.specialConfig?.template_text,
                        printerStore.data?._detailFieldNameMap
                      )}
                    </div>
                  </>
                ) : (
                  headText(col)
                )}
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {_.map(_.range(range.begin, range.end), i => {
            const row = tableData[i]
            const _special = row && row._special
            const _specialText = row && row._specialText
            const _customTr = row && row._customTr
            const _diyCategorySubtotal = row && row._diyCategorySubtotal
            const _diyTagSubtotal = row && row._diyTagSubtotal

            if (_specialText) {
              return (
                <CategoryTr
                  key={`category_${i}`}
                  config={config}
                  data={_specialText}
                />
              )
            }
            if (_special) {
              return (
                <SpecialTr
                  key={`special_${i}`}
                  config={config}
                  data={_special}
                />
              )
            }
            // 分类小计 & 自定义分类小计
            if (_diyCategorySubtotal) {
              const groupInfo = diyCategoryGroups.find(
                g => g.specialIndex === i
              )

              if (groupInfo && printerStore?.ready) {
                return (
                  <DiySummary
                    key={`diy_category_${i}`}
                    configKey='diyCategorySubtotal'
                    config={config}
                    printerStore={printerStore}
                    pageIndex={pageIndex}
                    range={{ begin: groupInfo.begin, end: groupInfo.end }}
                    getTableData={(store, key, arrange) => {
                      const all =
                        store.data._table[getDataKey(key, arrange)] || []
                      return all.slice(groupInfo.begin, groupInfo.end)
                    }}
                  />
                )
              }
            }

            if (_diyTagSubtotal) {
              const groupInfo = diyTagGroups.find(g => g.specialIndex === i)

              if (groupInfo && printerStore?.ready) {
                return (
                  <DiySummary
                    key={`diy_tag_${i}`}
                    configKey='diyTagSubtotal'
                    config={config}
                    printerStore={printerStore}
                    range={{ begin: groupInfo.begin, end: groupInfo.end }}
                    getTableData={(store, key, arrange) => {
                      const all =
                        store.data._table[getDataKey(key, arrange)] || []
                      return all.slice(groupInfo.begin, groupInfo.end)
                    }}
                  />
                )
              }
            }

            if (_customTr) {
              return <tr dangerouslySetInnerHTML={{ __html: _customTr }} />
            }

            // 如果项为空对象展现一个占满一行的td
            const isItemNone = !_.keys(tableData[i] || {}).length
            return (
              <tr style={{ height: `${customerRowHeight}px` }} key={i}>
                {isItemNone && !printerStore?.isAutoFilling ? (
                  <td colSpan='99' />
                ) : (
                  _.map(columns, (col, j) => {
                    const rowSpan = printerStore.templateTableRowSpan(
                      col.text,
                      dataKey,
                      i,
                      range.begin
                    )
                    // 说明该单元格不需要显示 已被合并
                    if (rowSpan === -1) {
                      return null
                    }

                    // 新的一页如果有需要合并单元格的则不显示数据
                    if (
                      range.begin &&
                      range.begin === i &&
                      Array.isArray(rowSpan)
                    ) {
                      return <td rowSpan={rowSpan[0]} />
                    }

                    return (
                      <td
                        key={j}
                        data-column-index={
                          // 仅多栏测量时记录列号，单栏和最终输出都不保留。
                          isMultiTable(dataKey) && !printerStore.ready
                            ? j
                            : undefined
                        }
                        data-name={getTableColumnName(name, col.index)}
                        style={{
                          ...getTdStyle(thWidths[j], col.style), // 显式传原列宽，沿用原正文规则。
                          ...col.style
                        }}
                        {...(rowSpan > 1 && {
                          rowSpan: rowSpan
                        })}
                        className={classNames({
                          active:
                            getTableColumnName(name, col.index) ===
                            printerStore.selected
                        })}
                        dangerouslySetInnerHTML={{
                          __html: col.isSpecialColumn
                            ? printerStore.templateSpecialDetails(
                                col,
                                dataKey,
                                i,
                                config.specialConfig?.template_text
                              )
                            : printerStore
                                .templateTable(col.text, dataKey, i, pageIndex)
                                .replace(/\(\)/g, '')
                        }}
                      />
                    )
                  })
                )}
              </tr>
            )
          })}
          {this.props.config.subtotal.isCommutationPlace
            ? PageSummarySubtotalTr()
            : subtotalTrPageSummary()}
          {/* 自定义每页合计 */}
          <DiySummary
            key={`diy_subtotal_${pageIndex}`}
            configKey='diySubtotal'
            config={config}
            printerStore={printerStore}
            range={range}
            pageIndex={pageIndex}
            getTableData={(store, key, arrange, range) => {
              const tableData =
                store.data._table[getDataKey(key, arrange)] || []
              return tableData.slice(range.begin, range.end)
            }}
          />
          <OverallOrder
            range={range}
            config={config}
            printerStore={printerStore}
            isLastTablePage={isLastTablePage}
          />
          <DiyOverallOrder
            range={range}
            config={config}
            printerStore={printerStore}
            pageIndex={pageIndex}
          />
        </tbody>
      </table>
    )
  }

  renderEmptyTable() {
    return (
      <table>
        <thead />
        <tbody>
          <tr />
        </tbody>
      </table>
    )
  }

  render() {
    let {
      config: { className, dataKey, arrange },
      name,
      placeholder,
      printerStore
    } = this.props
    dataKey = getDataKey(dataKey, arrange)
    const tableData = printerStore.data._table[dataKey] || []
    const active = printerStore.selectedRegion === name
    return (
      <div
        ref={this.ref}
        className={classNames(
          'gm-printer-table',
          'gm-printer-table-classname-' + (className || 'default'),
          { active }
        )}
        data-name={name}
        data-placeholder={placeholder}
        onClick={this.handleSelectedRegion}
      >
        {tableData.length ? this.renderDefault() : this.renderEmptyTable()}
      </div>
    )
  }
}

Table.propTypes = {
  config: PropTypes.object.isRequired,
  name: PropTypes.string.isRequired,
  range: PropTypes.object.isRequired,
  pageIndex: PropTypes.number.isRequired,
  placeholder: PropTypes.string,
  printerStore: PropTypes.object,
  isSomeSubtotalTr: PropTypes.bool,
  isLastTablePage: PropTypes.bool
}

Table.defaultProps = {
  isLastTablePage: true
}

export default Table
