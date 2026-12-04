import { describe, expect, it } from 'vitest'
import {
  BATCH_VIDEO_EXTENSIONS,
  buildNodeKey,
  computeFolderTotalsFromScan,
  computeSelectedFolderVideoCounts,
  countLoadedBatchVideos,
  fileSelectionKey,
  findNodeByPath,
  folderSelectionTotal,
  getAncestorKeys,
  groupKeyForFile,
  groupLabelForFile,
  groupSelectedFiles,
  isVideoSelectionKey,
  treeFullyLoadedBatch,
  updateNodeTree
} from '~~/shared/fileBrowserSelection'
import type { FileNode } from '~~/types'

function file(path: string, rootId?: string): FileNode {
  return { name: path.split('/').pop() || path, path, rootId, isDir: false }
}

function dir(path: string, children: FileNode[] = [], loaded = true, rootId?: string): FileNode {
  return { name: path.split('/').pop() || path, path, rootId, isDir: true, children, loaded }
}

describe('file browser selection helpers', () => {
  it('builds node keys with a default root fallback', () => {
    expect(buildNodeKey('Show/episode.mkv')).toBe('default:Show/episode.mkv')
    expect(buildNodeKey('Show', 'movies')).toBe('movies:Show')
    expect(fileSelectionKey(file('Show/episode.mkv', 'movies'))).toBe('movies:Show/episode.mkv')
    expect(fileSelectionKey(file('Show/episode.mkv'), 'movies')).toBe('movies:Show/episode.mkv')
    expect(fileSelectionKey(file('Show/episode.mkv'))).toBe('default:Show/episode.mkv')
  })

  it('detects video selection keys by their path extension', () => {
    expect(BATCH_VIDEO_EXTENSIONS).toContain('.mkv')
    expect(isVideoSelectionKey('movies:Show/episode.MKV')).toBe(true)
    expect(isVideoSelectionKey('episode.mp4')).toBe(true)
    expect(isVideoSelectionKey('movies:Show/subtitle.srt')).toBe(false)
    expect(isVideoSelectionKey('movies:Show/folder')).toBe(false)
  })

  it('counts selected videos per ancestor folder', () => {
    const counts = computeSelectedFolderVideoCounts([
      'movies:Show/episode.mkv',
      'movies:Show/S01/episode2.mp4',
      'movies:Movie/movie.mkv',
      'movies:Show/subtitle.srt'
    ])

    expect(counts).toEqual({
      'movies:Show': 2,
      'movies:Show/S01': 1,
      'movies:Movie': 1
    })
  })

  it('collects ancestor keys for directories and files', () => {
    expect(getAncestorKeys(dir('Show/S01'), 'movies')).toEqual([
      'movies:Show',
      'movies:Show/S01'
    ])
    expect(getAncestorKeys(file('Show/S01/episode.mkv'), 'movies')).toEqual([
      'movies:Show',
      'movies:Show/S01'
    ])
    expect(getAncestorKeys({ ...file('episode.mkv'), path: '' }, 'movies')).toEqual([])
  })

  it('updates and finds nodes by path without mutating unrelated branches', () => {
    const tree = [
      dir('Show', [file('Show/episode.mkv')]),
      file('movie.mkv')
    ]
    const updated = updateNodeTree(tree, 'Show/episode.mkv', node => ({ ...node, name: 'renamed.mkv' }))

    expect(findNodeByPath(updated, 'Show/episode.mkv')?.name).toBe('renamed.mkv')
    expect(findNodeByPath(updated, 'missing.mkv')).toBeNull()
    expect(tree[0]!.children![0]!.name).toBe('episode.mkv')
    expect(updated[1]).toBe(tree[1])
  })

  it('groups selected files by directory with sorted labels', () => {
    const files = [
      file('Show/S01/episode2.mkv', 'movies'),
      file('Movie/movie.mkv', 'movies'),
      file('Show/episode1.mkv', 'movies')
    ]

    expect(groupKeyForFile(files[0]!, 'movies')).toBe('movies:Show/S01')
    expect(groupKeyForFile(file('movie.mkv'), 'movies')).toBe('movies:')
    expect(groupLabelForFile(file('movie.mkv'), '电影库')).toBe('电影库 / 根目录')
    expect(groupLabelForFile(files[0]!, '电影库')).toBe('Show/S01')

    const groups = groupSelectedFiles(files, { fallbackRootId: 'movies', rootLabel: '电影库' })
    expect(groups.map(group => group.label)).toEqual(['Movie', 'Show', 'Show/S01'])
    expect(groups.map(group => group.files.map(node => node.path))).toEqual([
      ['Movie/movie.mkv'],
      ['Show/episode1.mkv'],
      ['Show/S01/episode2.mkv']
    ])
  })

  it('counts loaded videos and determines whether a tree is fully loaded', () => {
    const loadedTree = dir('Show', [
      file('Show/episode1.mkv'),
      dir('Show/S01', [file('Show/S01/episode2.mp4')]),
      file('Show/subtitle.srt')
    ])
    const partiallyLoaded = dir('Show', [file('Show/episode1.mkv')], false)

    expect(countLoadedBatchVideos(loadedTree)).toBe(2)
    expect(countLoadedBatchVideos(partiallyLoaded)).toBe(0)
    expect(treeFullyLoadedBatch(loadedTree)).toBe(true)
    expect(treeFullyLoadedBatch(partiallyLoaded)).toBe(false)
    expect(folderSelectionTotal(loadedTree, {}, 'movies')).toBe(2)
    expect(folderSelectionTotal(partiallyLoaded, {}, 'movies')).toBeNull()
    expect(folderSelectionTotal(partiallyLoaded, { 'movies:Show': 7 }, 'movies')).toBe(7)
  })

  it('computes folder totals from a directory scan', () => {
    const counts = computeFolderTotalsFromScan(dir('Show', [], false, 'movies'), [
      { path: 'Show/episode1.mkv' },
      { path: 'Show/S01/episode2.mkv' },
      { path: 'Show/S01/S02/episode3.mkv' }
    ], 'movies')

    expect(counts).toEqual({
      'movies:Show': 3,
      'movies:Show/S01': 2,
      'movies:Show/S01/S02': 1
    })
  })
})
