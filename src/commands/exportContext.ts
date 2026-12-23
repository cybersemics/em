import Command from '../@types/Command'
import { showModalActionCreator as showModal } from '../actions/showModal'
import ShareIcon from '../components/icons/ShareIcon'
import { getAllChildren } from '../selectors/getChildren'
import getRootPath from '../selectors/getRootPath'
import hasMulticursor from '../selectors/hasMulticursor'
import head from '../util/head'

const command = {
  id: 'exportContext',
  label: 'Export' as const,
  systemMenu: 'File',
  description: 'Download or copy the current context as plain text or html.',
  svg: ShareIcon,
  multicursor: false,
  canExecute: state => {
    if (state.cursor || hasMulticursor(state)) return true
    return getAllChildren(state, head(getRootPath(state))).length > 0
  },
  exec: dispatch => dispatch(showModal({ id: 'export' })),
  allowExecuteFromModal: true,
} satisfies Command

export default command
