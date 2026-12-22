import type {AttrChoice} from './types'

/** Browsers that leave UTC out still accept it. */
const TIMEZONES = [...new Set([...Intl.supportedValuesOf('timeZone'), 'UTC'])].sort()

export const timezoneChoice = (zone: string): AttrChoice => ({value: zone, display_name: zone})

/** The time zones that the browser knows. */
export const TIMEZONE_CHOICES = TIMEZONES.map(timezoneChoice)
