import { FC, PropsWithChildren } from 'react'
import { css, cx } from '../../styled-system/css'
import { editableRecipe } from '../../styled-system/recipes'
import { MIN_CONTENT_WIDTH_EM } from '../constants'
import isAttribute from '../util/isAttribute'
import FauxCaret from './FauxCaret'

/**
 * Shared component used by ThoughtAnnotation and BulletCursorOverlay.
 * In BulletCursorOverlay, we’re using it to fix a misalignment between the cursor overlay and the bullet position that only appears for certain thoughts (and not consistently).
 * The root cause is that one child inside ThoughtAnnotation is “leaking” its height into the parent and causing some inconsistencies that affecting the other components as well. Because of that, we’ve had to mimic ThoughtAnnotation to keep the cursor overlay’s position accurate.
 */
const ThoughtAnnotationWrapper: FC<
  PropsWithChildren<{
    cursorOverlay?: boolean
    ellipsizedUrl?: boolean
    multiline?: boolean
    value?: string
    styleAnnotation?: React.CSSProperties
    className?: string
    style?: React.CSSProperties
    isTableCol1?: boolean
    textMarkup?: string
    placeholder?: string
  }>
> = ({
  cursorOverlay,
  ellipsizedUrl,
  value,
  styleAnnotation,
  className,
  style,
  children,
  isTableCol1,
  textMarkup,
  placeholder,
}) => {
  return (
    <div
      aria-label='thought-annotation'
      className={css({
        position: 'absolute',
        userSelect: 'none',
        boxSizing: 'border-box',
        width: '100%',
        // maxWidth: '100%',
        marginTop: '0',
        display: 'inline-block',
        textAlign: 'left',
        verticalAlign: 'top',
        whiteSpace: 'pre-wrap',
        /* override editable-annotation's single line to have same width with .editable. 100% - 1em since .editable has padding-right 1em */
        maxWidth: ellipsizedUrl ? 'calc(100% - 2em)' : '100%',
      })}
    >
      <div
        className={
          cx(
            editableRecipe(),
            css({
              ...(value &&
                isAttribute(value) && {
                  backgroundColor: 'thoughtAnnotation',
                  // Keep the background clear of the bullet's cursor highlight, which reaches the left edge of the annotation.
                  // Move half of the editable's left padding to its left margin, where the background is not painted, so that the text does not move.
                  marginLeft: 'calc(1em - 18px + 0.1665em)',
                  paddingLeft: '0.1665em',
                  fontFamily: 'monospace',
                }),
              display: 'inline-block',
              // subtract the margin added to an attribute so that it wraps at the same width as the editable
              maxWidth: value && isAttribute(value) ? 'calc(100% - 0.1665em)' : '100%',
              boxSizing: 'border-box',
              // editableRecipe makes the text selectable, which would undo the wrapper's userSelect. On iOS, a quick flick
              // with the magnifier otherwise moved the selection into the next thought's line start faux caret, outside
              // every editable, while the thought being edited kept focus (#6314).
              userSelect: 'none',
              whiteSpace: ellipsizedUrl ? 'nowrap' : undefined,
              paddingRight: ellipsizedUrl || isTableCol1 ? '0.333em' : '1em',
              textAlign: isTableCol1 ? 'right' : 'left',
            }),
          )
          // disable intrathought linking until add, edit, delete, and expansion can be implemented
          // 'subthought-highlight': isEditing && focusOffset != null && subthought.contexts.length > (subthought.text === value ? 1 : 0) && subthoughtUnderSelection() && subthought.text === subthoughtUnderSelection().text
          // .subthought-highlight {
          //   border-bottom: solid 1px;
          // }
        }
        style={{
          ...styleAnnotation,
          minWidth: `${MIN_CONTENT_WIDTH_EM - 0.333 - 0.333}em`, // min width of thought (3em) - 0.333em left padding - 0.333em right padding
        }}
      >
        <span
          className={css({
            fontSize: '1.25em',
            margin: '-0.375em 0 0 -0.05em',
            position: 'absolute',
          })}
        >
          {/* only render FauxCaret for original component */}
          {!cursorOverlay && <FauxCaret caretType='thoughtStart' />}
        </span>
        <span
          className={cx(
            css({
              visibility: 'hidden',
              position: 'relative',
              clipPath: 'inset(0.001px 0 0.1em 0)',
              wordBreak: 'break-word',
              ...(ellipsizedUrl && {
                display: 'inline-block',
                textOverflow: 'ellipsis',
                overflow: 'hidden',
                whiteSpace: 'nowrap',
                maxWidth: '100%',
                /*
                    vertical-align: top; - This fixes the height difference problem of .thought-annotation and .thought
                    Here is the reference to the reason.
                    https://stackoverflow.com/questions/20310690/overflowhidden-on-inline-block-adds-height-to-parent
                */
                verticalAlign: 'top',
              }),
            }),
            className,
          )}
          style={style}
          dangerouslySetInnerHTML={{ __html: textMarkup || placeholder || '&ZeroWidthSpace;' }}
        />
        {children}
      </div>
    </div>
  )
}

export default ThoughtAnnotationWrapper
