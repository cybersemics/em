import { createRoot } from 'react-dom/client'
import GlobalQuickAddBox from './components/GlobalQuickAddBox'
import './index.css'

// The entry of quick-add.html, the page of the desktop app's Global Quick Add box. It loads only the box, so that none
// of em's interface or state is started in its window (see desktop/src/quick_add.rs).
createRoot(document.getElementById('root')!).render(<GlobalQuickAddBox />)
