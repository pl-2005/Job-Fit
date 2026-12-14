import { useQuery } from '@tanstack/react-query'
import { readPages } from '../shared/api'

export const statuses = {
  not_applied: '未投递', applied: '已投递', interviewing: '面试中',
  offer: '已获 Offer', rejected: '未通过', withdrawn: '已撤回',
}
export const progress = Object.entries(statuses).map(([value,label]) => ({ value,label }))
export type Company = {
  id: string; name: string; version: number; jobCount: number; website: string | null; notes: string | null
}
export type Job = {
  id: string; version: number; companyId: string; title: string; status: keyof typeof statuses
  dependencies: { resumes:number; applications:number; rounds:number; archives:number }
  lastAppliedOn: string | null; lastChannel: string | null
  location: string | null; url: string | null; notes: string | null; jd: string | null; jdRevisionId: string | null
}
export type Directory = { companies: Company[]; jobs: Job[] }

export function useDirectory() {
  return useQuery({
    queryKey: ['jobs'],
    queryFn: async (): Promise<Directory> => {
      const [companies, jobs] = await Promise.all([readPages<Company>('/companies'), readPages<Job>('/jobs')])
      return { companies: companies.sort((a,b) => a.name.localeCompare(b.name, 'zh')), jobs }
    },
  })
}
