import * as pipeline from './pipeline'
import * as segment from './segment'
import * as patrol from './patrol'
import * as track from './track'
import * as risk from './risk'
import * as photo from './photo'
import * as repair from './repair'
import * as repair_result from './repair_result'
import * as corrosion from './corrosion'
import * as protect from './protect'
import * as crossing from './crossing'
import * as third_party from './third_party'
import * as land from './land'
import * as sign from './sign'
import * as offline from './offline'
import * as emergency from './emergency'
import * as tool from './tool'
import * as handover from './handover'
import * as report from './report'

const DOMAINS = {
  pipeline,
  segment,
  patrol,
  track,
  risk,
  photo,
  repair,
  repair_result,
  corrosion,
  protect,
  crossing,
  third_party,
  land,
  sign,
  offline,
  emergency,
  tool,
  handover,
  report,
}

export function domainFor(key: string) {
  const domain = DOMAINS[key as keyof typeof DOMAINS]
  if (!domain) throw new Error(`没有登记名为 ${key} 的本地领域模块`)
  return domain
}
