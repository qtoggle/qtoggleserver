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
import {radioSize} from './radio-buttons'
import RadioButtons from './RadioButtons.vue'
import type {WidgetDefinition} from './registry'
import {registerWidget} from './registry'
import SequencePushButton from './SequencePushButton.vue'
import SliderWidget from './SliderWidget.vue'
import TextIndicator from './TextIndicator.vue'

function register(definition: Omit<WidgetDefinition, 'label'>): void {
    registerWidget({...definition, label: strings.widgets.names[definition.type] ?? definition.type})
}

const chart = {category: 'charts', newSize: {width: 3, height: 2}} as const
// Only the line and bar charts read the history.
const historyChart = {...chart, available: () => config.history_enabled} as const

register({type: 'BarChart', component: BarChart, icon: 'i-lucide-chart-column', ...historyChart, form: HistoryChartForm,
    formProps: {kind: 'bar'}, fromPort: historyChartFromPort})
register({type: 'LineChart', component: LineChart, icon: 'i-lucide-chart-line', ...historyChart, form: HistoryChartForm,
    formProps: {kind: 'line'}, fromPort: historyChartFromPort})
register({type: 'PieChart', component: PieChart, icon: 'i-lucide-chart-pie', ...chart, form: PieChartForm})

register({type: 'OnOffIndicator', component: OnOffIndicator, category: 'displays', icon: 'i-lucide-lightbulb',
    form: OnOffForm})
register({type: 'ProgressBar', component: ProgressBar, category: 'displays', icon: 'i-lucide-gauge',
    newSize: {width: 2, height: 1}, form: AnalogForm, formProps: {readonly: true}, fromPort: analogFromPort})
register({type: 'TextIndicator', component: TextIndicator, category: 'displays', icon: 'i-lucide-type',
    form: TextIndicatorForm, fromPort: textIndicatorFromPort})

register({type: 'MJPEGVideo', component: MJPEGVideo, category: 'media', icon: 'i-lucide-video',
    newSize: {width: 2, height: 2}, form: MJPEGVideoForm})

register({type: 'IncDecButtons', component: IncDecButtons, category: 'pushButtons', icon: 'i-lucide-diff',
    requestTimeout: true, form: IncDecForm, fromPort: incDecFromPort})
register({type: 'PushButton', component: PushButton, category: 'pushButtons', icon: 'i-lucide-pointer',
    requestTimeout: true, form: PushButtonForm})
register({type: 'RadioButtons', component: RadioButtons, category: 'pushButtons', icon: 'i-lucide-circle-dot',
    requestTimeout: true, size: widget => radioSize(widget.config),
    form: RadioButtonsForm})
register({type: 'SequencePushButton', component: SequencePushButton, category: 'pushButtons',
    icon: 'i-lucide-list-ordered', form: SequenceForm})

register({type: 'MultiValueSlider', component: MultiValueSlider, category: 'slidersKnobs',
    icon: 'i-lucide-sliders-vertical', requestTimeout: true, form: AnalogForm, formProps: {ticksOnly: true},
    fromPort: analogFromPort})
register({type: 'OnOffButton', component: OnOffButton, category: 'slidersKnobs', icon: 'i-lucide-toggle-right',
    requestTimeout: true, form: OnOffForm, formProps: {portFilter: (port: Port) => port.writable}})
register({type: 'Slider', component: SliderWidget, category: 'slidersKnobs', icon: 'i-lucide-sliders-horizontal',
    newSize: {width: 2, height: 1}, requestTimeout: true, form: AnalogForm, fromPort: analogFromPort})
