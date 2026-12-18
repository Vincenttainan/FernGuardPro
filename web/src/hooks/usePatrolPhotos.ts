/** 巡檢照片清單（每 10 秒更新，新上傳的照片會自動出現）。 */
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/endpoints';
import { POLL } from './intervals';
import { keys } from './keys';

export function usePatrolPhotos() {
  return useQuery({
    queryKey: keys.patrolPhotos,
    queryFn: api.patrolPhotos,
    refetchInterval: POLL.photos,
  });
}
