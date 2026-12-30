import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Play, Plus, Star, Trash2, Video } from 'lucide-react'
import { useTranslation } from 'react-i18next'

function VideoPreview({ video, thumbnail = false, label }) {
  const { t } = useTranslation()
  if (video.type === 'file') {
    return (
      <video src={video.url} playsInline controls={!thumbnail} muted={thumbnail}
        aria-label={thumbnail ? undefined : label} aria-hidden={thumbnail || undefined}
        preload="metadata" />
    )
  }
  const youtube = video.type === 'youtube'
  const id = encodeURIComponent(video.videoId || '')
  const poster = youtube
    ? 'https://img.youtube.com/vi/' + id + '/hqdefault.jpg'
    : 'https://drive.google.com/thumbnail?id=' + id + '&sz=w960'
  const image = <img src={poster} alt="" onError={(event) => { event.currentTarget.hidden = true }} />
  if (thumbnail) return image
  return (
    <a className="sp-media-link" target="_blank" rel="noopener noreferrer"
      href={youtube ? 'https://www.youtube.com/watch?v=' + id : 'https://drive.google.com/file/d/' + id + '/view'}>
      {image}
      <span>
        <Play size={18} fill="currentColor" />
        {t(youtube ? 'oap_journeyMediaVideoYoutube' : 'oap_journeyMediaVideoGdrive')}
      </span>
    </a>
  )
}

export default function SellerMediaGallery({
  photos, videos, maxPhotos, maxVideos, openDrawer, onChooseCover, onRemovePhoto, onRemoveVideo,
}) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState(null)
  const strip = useRef(null)
  const previous = useRef({ photos: photos.length, videos: videos.length })
  const items = [...photos, ...videos]
  const index = Math.max(0, items.findIndex((item) => item.id === selected))
  const active = items[index]
  const isVideo = index >= photos.length
  const canAddPhoto = photos.length < maxPhotos
  const canAddVideo = videos.length < maxVideos

  // Keep the preview independent from the cover, which is always photos[0].
  useEffect(() => {
    const before = previous.current
    if (photos.length > before.photos) setSelected(photos[before.photos].id)
    else if (videos.length > before.videos) setSelected(videos[before.videos].id)
    previous.current = { photos: photos.length, videos: videos.length }
  }, [photos, videos])

  useEffect(() => {
    const row = strip.current
    const tile = row?.children[index]
    if (!tile) return
    const bounds = row.getBoundingClientRect()
    const { left, right } = tile.getBoundingClientRect()
    if (left < bounds.left) row.scrollLeft -= bounds.left - left + 4
    else if (right > bounds.right) row.scrollLeft += right - bounds.right + 4
  }, [index, active?.id])

  if (!active) {
    return (
      <div className="sp-media-empty">
        <button type="button" aria-haspopup="dialog" onClick={() => openDrawer('photo')}>
          <span><ImagePlus size={24} /><Plus size={19} /></span>
          {t('oap_journeyMediaAddCard')}
          <small>{t('sellerStudio.photoLimit', { count: maxPhotos })}</small>
        </button>
        <button type="button" aria-haspopup="dialog" onClick={() => openDrawer('video')}>
          <span><Video size={24} /><Plus size={19} /></span>
          {t('oap_journeyMediaVideoEmpty')}
          <small>{t('sellerStudio.videoLimit', { count: maxVideos })}</small>
        </button>
        <p>{t('sellerStudio.coverHint')}</p>
      </div>
    )
  }

  return (
    <div className="sp-media-gallery">
      <div className="sp-media-preview">
        {isVideo
          ? <VideoPreview key={active.id} video={active} label={t('oap_mediaVideoBadge')} />
          : <img key={active.id} src={active.preview} alt={t('sellerStudio.mediaPhoto', { number: index + 1 })} />}
        <span className="sp-media-counter">{index + 1} / {items.length}</span>
        <button className="sp-media-remove" type="button"
          aria-label={t(isVideo ? 'oap_mediaRemoveVideo' : 'oap_mediaRemovePhoto')}
          onClick={() => {
            setSelected((items[index + 1] || items[index - 1])?.id ?? null)
            if (isVideo) onRemoveVideo(active.id)
            else onRemovePhoto(active.id)
          }}>
          <Trash2 size={18} />
        </button>
        {!isVideo && (index === 0 ? (
          <span role="status" className="sp-media-cover">
            <Star size={16} fill="currentColor" />{t('sellerStudio.cover')}
          </span>
        ) : (
          <button className="sp-media-cover" type="button" onClick={() => onChooseCover(active.id)}>
            <Star size={17} />{t('sellerStudio.setCover')}
          </button>
        ))}
      </div>
      <div className="sp-media-strip">
        {(canAddPhoto || canAddVideo) && (
          <button className="sp-media-add" type="button" aria-label={t('oap_journeyMediaDrawerTitle')}
            aria-haspopup="dialog" onClick={() => openDrawer(canAddPhoto ? 'photo' : 'video')}>
            <Plus size={26} />
          </button>
        )}
        <div className="sp-media-thumbs" ref={strip}>
          {items.map((item, i) => {
            const video = i >= photos.length
            const label = video
              ? t('sellerStudio.mediaVideo', { number: i - photos.length + 1 })
              : t('sellerStudio.mediaPhoto', { number: i + 1 })
            return (
              <button key={item.id} type="button" aria-pressed={i === index}
                aria-label={!video && !i ? label + ' · ' + t('sellerStudio.cover') : label}
                onClick={() => setSelected(item.id)}>
                {video ? <VideoPreview video={item} thumbnail /> : <img src={item.preview} alt="" />}
                {video && <Play size={18} fill="currentColor" />}
                {!video && !i && <Star size={14} fill="currentColor" />}
              </button>
            )
          })}
        </div>
      </div>
      {!photos.length && <small>{t('oap_publishPhotoRequired')}</small>}
    </div>
  )
}
