import OnOffButton from './OnOffButton.vue'
import OnOffIndicator from './OnOffIndicator.vue'
import PushButton from './PushButton.vue'
import {registerWidget} from './registry'
import TextIndicator from './TextIndicator.vue'

registerWidget({type: 'OnOffButton', component: OnOffButton, category: 'slidersKnobs'})
registerWidget({type: 'OnOffIndicator', component: OnOffIndicator, category: 'displays'})
registerWidget({type: 'TextIndicator', component: TextIndicator, category: 'displays'})
registerWidget({type: 'PushButton', component: PushButton, category: 'pushButtons'})
