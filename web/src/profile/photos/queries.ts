import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { read, readPages, type Asset } from '../../shared/api'

export type Photo = { id: string; asset: Asset; label: string }
export type PhotoPage = { items: Photo[]; nextCursor: string | null; total: number }

export const photoPageSize = 12

export function usePhotos() {
  return useQuery({
    queryKey: ['profile', 'photos'],
    queryFn: () => readPages<Photo>('/profile/photos'),
  })
}

export function photoPageOptions(cursor: string | null, limit = photoPageSize) {
  return {
    queryKey: ['profile', 'photos', 'page', cursor, limit],
    queryFn: () => read<PhotoPage>('/profile/photos?limit=' + limit + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '')),
  }
}

export function usePhotoPage(cursor: string | null) {
  return useQuery({ ...photoPageOptions(cursor), placeholderData: keepPreviousData })
}

export function usePhoto(id?: string | null) {
  return useQuery({
    queryKey: ['profile', 'photos', 'detail', id],
    queryFn: () => read<Photo>('/profile/photos/' + id),
    enabled: !!id,
  })
}
