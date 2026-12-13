import { useQuery } from '@tanstack/react-query'
import { readPages, type Asset } from '../../shared/api'

export type Photo = { id: string; asset: Asset; label: string }

export function usePhotos() {
  return useQuery({
    queryKey: ['profile', 'photos'],
    queryFn: () => readPages<Photo>('/profile/photos'),
  })
}
