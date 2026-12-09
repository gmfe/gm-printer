import EditorStore from '../common/editor_store'
import { action, observable, set } from 'mobx'
import i18next from '../../locales'
import { getDataKeySuffix, isLastColDataKey } from '../common/data_key_util'

const getPurchaseDefaultDetailText = () =>
  i18next.t('{{采购数量_采购单位}}{{采购单位}}*{{商户名}}*{{商品备注}}')

/** 创建/切换「单列-最后一列」时，明细列 text 应与 template_text 一致 */
const resolveDetailTemplateText = (tableConfig, specialTableConfig) => {
  const existing = tableConfig.specialConfig?.template_text
  if (existing) return existing
  if (
    specialTableConfig &&
    specialTableConfig.defaultDetailText !== undefined
  ) {
    return specialTableConfig.defaultDetailText
  }
  return getPurchaseDefaultDetailText()
}

const syncLastColColumnText = tableConfig => {
  if (!isLastColDataKey(tableConfig.dataKey)) return
  const templateText = tableConfig.specialConfig?.template_text
  if (!templateText) return
  const specialCol = tableConfig.columns?.find(o => o.isSpecialColumn)
  if (specialCol) specialCol.text = templateText
}

class Store extends EditorStore {
  constructor({ defaultTableDataKey }) {
    super()
    this.defaultTableDataKey = defaultTableDataKey
  }

  @observable
  customerTag = false

  @action.bound
  init(config, data) {
    super.init(config, data)
    if (config?.contents) {
      config.contents.forEach(tableConfig => {
        if (tableConfig?.type === 'table') syncLastColColumnText(tableConfig)
      })
    }
    // 需求1058853：预置「列名显示明细字段名」开关 key（默认 false）
    // mobx 4 的坑：模板 JSON 中不存在的 key，observer 组件首次 render 读取（undefined）不建立依赖，
    // switchShowDetailFieldName 的 set() 动态添加新 key 也不触发重渲染 → 点击开关后 store 值已变但开关不翻转。
    // init 后（首次渲染前）预置，首 render 即读到已存在 key，依赖正常建立，后续 set 走已存在 key 赋值路径正常触发。
    // 注意：必须遍历 this.config.contents（observable 路径，元素已增强）；
    // config.contents 的元素是 plain 对象，对它 set() 会报 [mobx] 'set()' can only be used on observable objects
    if (this.config?.contents) {
      this.config.contents.forEach(tableConfig => {
        if (
          tableConfig?.type === 'table' &&
          tableConfig.specialConfig &&
          tableConfig.show_detail_field_name === undefined
        ) {
          set(tableConfig, { show_detail_field_name: false })
        }
      })
    }
  }

  @action.bound
  setPurchaseTableKey(dataKey, specialTableConfig) {
    this.selected = null
    this.setTableDataKey(dataKey)

    const arr = this.selectedRegion.split('.')
    const tableConfig = this.config.contents[arr[2]]

    const newCols = tableConfig.columns.filter(o => !o.isSpecialColumn)
    tableConfig.columns.replace(newCols)

    if (isLastColDataKey(dataKey)) {
      // 补预置开关 key(需求1058853):运行时新增的表格(右键添加)不经过 init 预置,
      // 首次渲染读取 undefined 的 key 不建立 mobx4 依赖,后点开关不翻转;
      // 切换到最后一列布局是开关 UI 出现的必经路径,在此补上,保证首渲染时 key 已存在
      if (tableConfig.show_detail_field_name === undefined) {
        set(tableConfig, { show_detail_field_name: false })
      }
      const templateText = resolveDetailTemplateText(
        tableConfig,
        specialTableConfig
      )
      tableConfig.columns.push({
        head: i18next.t('明细'),
        headStyle: { textAlign: 'center' },
        style: { textAlign: 'left' },
        isSpecialColumn: true,
        separator: '+',
        specialDetailsKey: '__details',
        text: templateText
      })
      const suffix = getDataKeySuffix(dataKey)
      tableConfig.columns[tableConfig.columns.length - 1].detailLastColType =
        suffix === 'last_col'
          ? 'purchase_last_col'
          : 'purchase_last_col_noLineBreak'
    }
  }

  @action.bound
  setSpecialText(value) {
    const arr = this.selectedRegion.split('.')
    const tableConfig = this.config.contents[arr[2]]

    tableConfig.specialConfig.template_text = value
    if (isLastColDataKey(tableConfig.dataKey)) {
      const specialCol = tableConfig.columns.find(o => o.isSpecialColumn)
      if (specialCol) specialCol.text = value
    }
  }

  @action.bound
  setSpecialStyle(value) {
    const arr = this.selectedRegion.split('.')
    const tableConfig = this.config.contents[arr[2]]

    tableConfig.specialConfig.style = value
    if (isLastColDataKey(tableConfig.dataKey)) {
      const specialCol = tableConfig.columns.find(o => o.isSpecialColumn)
      if (specialCol) specialCol.style = value
    }
  }

  @action.bound
  specialTextAddField(fieldText) {
    const arr = this.selectedRegion.split('.')
    const tableConfig = this.config.contents[arr[2]]

    tableConfig.specialConfig.template_text += fieldText
    if (isLastColDataKey(tableConfig.dataKey)) {
      const specialCol = tableConfig.columns.find(o => o.isSpecialColumn)
      if (specialCol) specialCol.text += fieldText
    }
  }

  @action.bound
  switchCustomerTag(val) {
    const arr = this.selectedRegion.split('.')
    this.config.contents[arr[2]].customerTag = val
  }

  // 「列名显示明细字段名」开关(需求1058853):仅「单列-总表最后一列(换行/不换行)」布局的明细列使用
  // 存在 tableConfig 根上(同 customerTag/detail_sort_type),切换布局时特殊列会重建,根上的字段不丢
  @action.bound
  switchShowDetailFieldName(val) {
    const arr = this.selectedRegion.split('.')
    const tableConfig = this.config.contents[arr[2]]
    // mobx 4 不跟踪对新增字段的直接赋值,用 set() 触发 observable 更新(同 setPurchaseDetailSortKey)
    set(tableConfig, { show_detail_field_name: val })
  }
}

export default new Store({ defaultTableDataKey: 'purchase_no_detail' })
