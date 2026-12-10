import type {Port} from '@/api/types'
import {config} from '@/config'
import {strings} from '@/strings'

import BarChart from './BarChart.vue'
import AnalogForm from './forms/AnalogForm.vue'
import {analogFromPort, historyChartFromPort, incDecFromPort, textIndicatorFromPort} from './forms/from-port'
import HistoryChartForm from './forms/HistoryChartForm.vue'
import IncDecForm from './forms/IncDecForm.vue'
import MJPEGVideoForm from './forms/MJPEGVideoForm.vue'
import OnOffForm from './forms/OnOffForm.vue'
import PieChartForm from './forms/PieChartForm.vue'
import PushButtonForm from './forms/PushButtonForm.vue'
import RadioButtonsForm from './forms/RadioButtonsForm.vue'
import SequenceForm from './forms/SequenceForm.vue'
import TextIndicatorForm from './forms/TextIndicatorForm.vue'
import IncDecButtons from './IncDecButtons.vue'
import LineChart from './LineChart.vue'
import MJPEGVideo from './MJPEGVideo.vue'
import MultiValueSlider from './MultiValueSlider.vue'
import OnOffButton from './OnOffButton.vue'
import OnOffIndicator from './OnOffIndicator.vue'
import PieChart from './PieChart.vue'
import ProgressBar from './ProgressBar.vue'
import PushButton from './PushButton.vue'
import {NEW_RADIO_BUTTON_SIZE, radioSize} from './radio-buttons'
import RadioButtons from './RadioButtons.vue'
import type {WidgetDefinition} from './registry'
import {registerWidget} from './registry'
import SequencePushButton from './SequencePushButton.vue'
import SliderWidget from './SliderWidget.vue'
import TextIndicator from './TextIndicator.vue'

function register(definition: Omit<WidgetDefinition, 'label'>): void {
    registerWidget({...definition, label: strings.widgets.names[definition.type] ?? definition.type})
}

const chart = {category: 'charts', newSize: {width: 6, height: 3}} as const
// Only the line and bar charts read the history.
const historyChart = {...chart, available: () => config.history_enabled} as const

register({type: 'BarChart', component: BarChart, icon: 'i-bi-bar-chart', ...historyChart, form: HistoryChartForm,
    formProps: {kind: 'bar'}, fromPort: historyChartFromPort})
register({type: 'LineChart', component: LineChart, icon: 'i-bi-graph-up', ...historyChart, form: HistoryChartForm,
    formProps: {kind: 'line'}, fromPort: historyChartFromPort})
register({type: 'PieChart', component: PieChart, icon: 'i-bi-pie-chart', ...chart, form: PieChartForm})

register({type: 'OnOffIndicator', component: OnOffIndicator, category: 'displays', icon: 'i-bi-lightbulb',
    newSize: {width: 2, height: 2}, form: OnOffForm})
register({type: 'ProgressBar', component: ProgressBar, category: 'displays', icon: 'i-bi-speedometer2',
    newSize: {width: 4, height: 1}, form: AnalogForm, formProps: {readonly: true}, fromPort: analogFromPort})
register({type: 'TextIndicator', component: TextIndicator, category: 'displays', icon: 'i-bi-fonts',
    newSize: {width: 2, height: 3}, form: TextIndicatorForm, fromPort: textIndicatorFromPort})

register({type: 'MJPEGVideo', component: MJPEGVideo, category: 'media', icon: 'i-bi-camera-video',
    newSize: {width: 6, height: 3}, form: MJPEGVideoForm})

register({type: 'IncDecButtons', component: IncDecButtons, category: 'pushButtons', icon: 'i-bi-plus-slash-minus',
    newSize: {width: 4, height: 1}, requestTimeout: true, form: IncDecForm, fromPort: incDecFromPort})
register({type: 'PushButton', component: PushButton, category: 'pushButtons', icon: 'i-bi-hand-index',
    newSize: {width: 2, height: 2}, requestTimeout: true, form: PushButtonForm})
register({type: 'RadioButtons', component: RadioButtons, category: 'pushButtons', icon: 'i-bi-record-circle',
    requestTimeout: true, size: widget => radioSize(widget.config), newConfig: {buttonSize: NEW_RADIO_BUTTON_SIZE},
    form: RadioButtonsForm})
register({type: 'SequencePushButton', component: SequencePushButton, category: 'pushButtons',
    icon: 'i-bi-list-ol', newSize: {width: 2, height: 2}, form: SequenceForm})

register({type: 'MultiValueSlider', component: MultiValueSlider, category: 'slidersKnobs',
    icon: 'i-bi-sliders2-vertical', newSize: {width: 4, height: 1}, requestTimeout: true, form: AnalogForm,
    formProps: {ticksOnly: true}, fromPort: analogFromPort})
register({type: 'OnOffButton', component: OnOffButton, category: 'slidersKnobs', icon: 'i-bi-toggle-on',
    newSize: {width: 4, height: 2}, requestTimeout: true, form: OnOffForm,
    formProps: {portFilter: (port: Port) => port.writable}})
register({type: 'Slider', component: SliderWidget, category: 'slidersKnobs', icon: 'i-bi-sliders',
    newSize: {width: 4, height: 1}, requestTimeout: true, form: AnalogForm, fromPort: analogFromPort})
