import BarChart from './BarChart.vue'
import IncDecButtons from './IncDecButtons.vue'
import MJPEGVideo from './MJPEGVideo.vue'
import MultiValueSlider from './MultiValueSlider.vue'
import OnOffButton from './OnOffButton.vue'
import OnOffIndicator from './OnOffIndicator.vue'
import ProgressBar from './ProgressBar.vue'
import PieChart from './PieChart.vue'
import PushButton from './PushButton.vue'
import {radioSize} from './radio-buttons'
import RadioButtons from './RadioButtons.vue'
import LineChart from './LineChart.vue'
import {registerWidget} from './registry'
import SequencePushButton from './SequencePushButton.vue'
import SliderWidget from './SliderWidget.vue'
import TextIndicator from './TextIndicator.vue'

registerWidget({type: 'OnOffButton', component: OnOffButton, category: 'slidersKnobs'})
registerWidget({type: 'OnOffIndicator', component: OnOffIndicator, category: 'displays'})
registerWidget({type: 'TextIndicator', component: TextIndicator, category: 'displays'})
registerWidget({type: 'PushButton', component: PushButton, category: 'pushButtons'})
registerWidget({type: 'SequencePushButton', component: SequencePushButton, category: 'pushButtons'})
registerWidget({type: 'Slider', component: SliderWidget, category: 'slidersKnobs'})
registerWidget({type: 'MultiValueSlider', component: MultiValueSlider, category: 'slidersKnobs'})
registerWidget({type: 'ProgressBar', component: ProgressBar, category: 'displays'})
registerWidget({type: 'IncDecButtons', component: IncDecButtons, category: 'pushButtons'})
registerWidget({
    type: 'RadioButtons', component: RadioButtons, category: 'pushButtons', size: widget => radioSize(widget.config)
})
registerWidget({type: 'MJPEGVideo', component: MJPEGVideo, category: 'media'})
registerWidget({type: 'BarChart', component: BarChart, category: 'charts'})
registerWidget({type: 'LineChart', component: LineChart, category: 'charts'})
registerWidget({type: 'PieChart', component: PieChart, category: 'charts'})
