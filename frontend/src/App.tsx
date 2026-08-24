import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react"
import {
  Badge,
  Box,
  Button,
  Field,
  Flex,
  Grid,
  Heading,
  HStack,
  IconButton,
  Input,
  NativeSelect,
  Spinner,
  Stack,
  Text,
} from "@chakra-ui/react"
import {
  LuBlend,
  LuCrop,
  LuDownload,
  LuExpand,
  LuFocus,
  LuImage,
  LuMaximize2,
  LuMinimize2,
  LuRefreshCw,
  LuRotateCcw,
  LuRotateCw,
  LuScanLine,
  LuSparkles,
  LuUpload,
  LuWandSparkles,
} from "react-icons/lu"

import { ColorModeButton } from "./components/ui/color-mode"
import {
  createJob,
  getImageSession,
  revertImageSession,
  uploadImage,
  type ImageSessionResponse,
  type JobStatus,
} from "./api"
import { desktopToolRailWidth } from "./editor-layout"
import {
  buildOperationPayload,
  createRequestGenerationGuard,
  downloadFilename,
  formatByteSavings,
  formatComparisonSummary,
  imageSelectionDisabled,
  isImageFile,
  isActiveJobStatus,
  jobStatusFromSession,
  pollImageSessionUntilIdle,
  previewImageUrl,
  resolveDynamicFieldDefaults,
  type PreviewMode,
  type UploadState,
} from "./editor-state"
import { imageOperations, type ImageOperation, type OperationField } from "./image-operations"

const operationIcons = {
  RESIZE_IMAGE: LuExpand,
  CROP_IMAGE: LuCrop,
  ROTATE_IMAGE: LuRotateCw,
  CONVERT_IMAGE: LuRefreshCw,
  COMPRESS_IMAGE: LuMinimize2,
  BLUR_IMAGE: LuFocus,
  SHARPEN_IMAGE: LuSparkles,
  GRAYSCALE_IMAGE: LuScanLine,
  COMPOSITE_IMAGE: LuBlend,
  GENERATE_THUMBNAIL: LuImage,
}

function FieldControl({ field }: { field: OperationField }) {
  const initialValue = field.defaultValue ?? ""

  if (field.type === "select") {
    return (
      <Field.Root>
        <Field.Label>{field.label}</Field.Label>
        <NativeSelect.Root size="sm">
          <NativeSelect.Field defaultValue={initialValue} name={field.name}>
            {field.options?.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </NativeSelect.Field>
          <NativeSelect.Indicator />
        </NativeSelect.Root>
      </Field.Root>
    )
  }

  if (field.type === "range") return <RangeField field={field} />

  return (
    <Field.Root>
      <Field.Label>{field.label}</Field.Label>
      <Input
        defaultValue={initialValue}
        min={field.min}
        name={field.name}
        placeholder={field.placeholder}
        size="sm"
        step={field.step}
        type={field.type === "number" ? "number" : "text"}
      />
      {field.help && <Field.HelperText>{field.help}</Field.HelperText>}
    </Field.Root>
  )
}

function RangeField({ field }: { field: OperationField }) {
  const [value, setValue] = useState(Number(field.defaultValue ?? field.min ?? 0))

  return (
    <Field.Root>
      <Flex justify="space-between" align="center">
        <Field.Label mb="0">{field.label}</Field.Label>
        <Text fontFamily="mono" fontSize="xs" color="fg.muted">{value}</Text>
      </Flex>
      <Box
        as="input"
        aria-label={field.label}
        accentColor="var(--chakra-colors-orange-500)"
        min={field.min}
        max={field.max}
        name={field.name}
        onChange={(event: ChangeEvent<HTMLInputElement>) => setValue(Number(event.currentTarget.value))}
        step={field.step}
        type="range"
        value={value}
        width="full"
      />
    </Field.Root>
  )
}

function ToolRail({ active, onChange }: { active: ImageOperation; onChange: (operation: ImageOperation) => void }) {
  return (
    <Box
      as="nav"
      aria-label="Image operations"
      borderColor="border.subtle"
      borderRightWidth={{ base: "0", lg: "1px" }}
      borderBottomWidth={{ base: "1px", lg: "0" }}
      bg="bg.panel"
      overflowX={{ base: "auto", lg: "visible" }}
      px={{ base: "3", lg: "3" }}
      py={{ base: "2", lg: "5" }}
    >
      <Text display={{ base: "none", lg: "block" }} px="2" mb="3" fontSize="xs" fontWeight="bold" letterSpacing="0.14em" color="fg.muted">TOOLS</Text>
      <Flex direction={{ base: "row", lg: "column" }} gap="1" minW="max-content">
        {imageOperations.map((operation) => {
          const Icon = operationIcons[operation.type]
          const isActive = operation.type === active.type
          return (
            <Button
              key={operation.type}
              aria-current={isActive ? "page" : undefined}
              colorPalette={isActive ? "orange" : "gray"}
              justifyContent={{ base: "center", lg: "flex-start" }}
              onClick={() => onChange(operation)}
              size="sm"
              variant={isActive ? "subtle" : "ghost"}
            >
              <Icon />
              {operation.shortLabel}
            </Button>
          )
        })}
      </Flex>
    </Box>
  )
}

function App() {
  const [activeOperation, setActiveOperation] = useState(imageOperations[0])
  const [file, setFile] = useState<File | null>(null)
  const [imageSession, setImageSession] = useState<ImageSessionResponse | null>(null)
  const [uploadState, setUploadState] = useState<UploadState>("idle")
  const [jobStatus, setJobStatus] = useState<JobStatus | null>(null)
  const [previewMode, setPreviewMode] = useState<PreviewMode>("current")
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isReverting, setIsReverting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [zoom, setZoom] = useState(75)
  const [isDraggingOver, setIsDraggingOver] = useState(false)
  const [overlaySession, setOverlaySession] = useState<ImageSessionResponse | null>(null)
  const [isUploadingOverlay, setIsUploadingOverlay] = useState(false)
  const [overlayError, setOverlayError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const overlayFileInputRef = useRef<HTMLInputElement>(null)
  const requestGuardRef = useRef(createRequestGenerationGuard())
  const submittedRevisionRef = useRef(0)

  const hasActiveJob = isActiveJobStatus(jobStatus)
  const imageSessionId = imageSession?.id
  const shouldPoll = Boolean(imageSessionId && hasActiveJob)
  const disableImageSelection = imageSelectionDisabled(uploadState, isSubmitting)
  const queueDisabled = !imageSession
    || uploadState === "uploading"
    || isSubmitting
    || isReverting
    || hasActiveJob

  function onDragOver(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    if (!disableImageSelection) setIsDraggingOver(true)
  }

  function onDragEnter(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    if (!disableImageSelection) setIsDraggingOver(true)
  }

  function onDragLeave(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    setIsDraggingOver(false)
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    setIsDraggingOver(false)
    if (disableImageSelection) return
    const droppedFile = e.dataTransfer.files?.[0]
    if (droppedFile && isImageFile(droppedFile)) {
      void onSelectFile(droppedFile)
    }
  }

  async function onSelectFile(selected: File) {
    const requestGeneration = requestGuardRef.current.advance()
    setFile(selected)
    setImageSession(null)
    setOverlaySession(null)
    setJobStatus(null)
    setPreviewMode("current")
    setIsSubmitting(false)
    setError(null)
    setUploadState("uploading")

    try {
      const session = await uploadImage(selected)
      if (!requestGuardRef.current.isCurrent(requestGeneration)) return
      setImageSession(session)
      setUploadState("ready")
    } catch (uploadError) {
      if (!requestGuardRef.current.isCurrent(requestGeneration)) return
      setUploadState("error")
      setError(errorMessage(uploadError, "Image upload failed"))
    }
  }

  async function onRevertImage() {
    if (!imageSession || queueDisabled) return
    setIsReverting(true)
    setError(null)

    try {
      const reverted = await revertImageSession(imageSession.id)
      setImageSession(reverted)
      setJobStatus(null)
      setPreviewMode("current")
    } catch (revertError) {
      setError(errorMessage(revertError, "Unable to revert image session"))
    } finally {
      setIsReverting(false)
    }
  }

  async function onSelectOverlayFile(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.currentTarget.files?.[0]
    event.currentTarget.value = ""
    if (!selected) return

    setIsUploadingOverlay(true)
    setOverlayError(null)

    try {
      const session = await uploadImage(selected)
      setOverlaySession(session)
    } catch (err) {
      setOverlayError(errorMessage(err, "Overlay upload failed"))
    } finally {
      setIsUploadingOverlay(false)
    }
  }

  async function onQueueJob(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!imageSession || queueDisabled) return

    const requestGeneration = requestGuardRef.current.current()
    submittedRevisionRef.current = imageSession.revision
    setError(null)
    setIsSubmitting(true)

    try {
      const payload = buildOperationPayload(
        new FormData(event.currentTarget),
        activeOperation.fields,
      )
      await createJob({
        type: activeOperation.type,
        imageSessionId: imageSession.id,
        payload,
      })
      if (!requestGuardRef.current.isCurrent(requestGeneration)) return
      setJobStatus("QUEUED")
    } catch (jobError) {
      if (!requestGuardRef.current.isCurrent(requestGeneration)) return
      setError(errorMessage(jobError, "Unable to queue job"))
    } finally {
      if (requestGuardRef.current.isCurrent(requestGeneration)) {
        setIsSubmitting(false)
      }
    }
  }

  useEffect(() => {
    if (!imageSessionId || !shouldPoll) return

    const controller = new AbortController()
    pollImageSessionUntilIdle({
      id: imageSessionId,
      readSession: getImageSession,
      signal: controller.signal,
      onUpdate: (session) => {
        const nextStatus = jobStatusFromSession(
          submittedRevisionRef.current,
          session,
        )
        setImageSession(session)
        setJobStatus(nextStatus)
        if (nextStatus === "FAILED") {
          setError("Job ended without producing a new image revision")
        }
      },
    }).catch((pollError: unknown) => {
      if (controller.signal.aborted) return
      setJobStatus("FAILED")
      setError(errorMessage(pollError, "Unable to refresh job status"))
    })

    return () => controller.abort()
  }, [imageSessionId, shouldPoll])

  const editorStatus = uploadState === "uploading"
    ? "Uploading image…"
    : isSubmitting
      ? "Submitting job…"
      : isReverting
        ? "Reverting image…"
        : jobStatus
          ? `Job status: ${jobStatus.toLowerCase()}`
          : imageSession
            ? `Revision ${imageSession.revision} ready`
            : "Choose an image to begin"
  const imagePreviewUrl = imageSession
    ? previewImageUrl(imageSession, previewMode)
    : undefined
  const resolvedFields = resolveDynamicFieldDefaults(
    activeOperation.fields,
    imageSession,
  )

  return (
    <Grid minH="100dvh" bg="bg.subtle" color="fg" gridTemplateRows="64px 1fr 48px">
      <Flex as="header" align="center" justify="space-between" px={{ base: "4", md: "6" }} bg="bg.panel" borderBottomWidth="1px" borderColor="border.subtle">
        <HStack gap="3">
          <Flex boxSize="9" align="center" justify="center" rounded="lg" bg="orange.500" color="white"><LuWandSparkles size="18" /></Flex>
          <Box>
            <Heading as="h1" size="sm" letterSpacing="0.08em">RenderQ</Heading>
            <Text display={{ base: "none", sm: "block" }} fontSize="xs" color="fg.muted">Image Processing Tool</Text>
          </Box>
        </HStack>
        <HStack gap="2">
          {imageSession && (
            <Button
              as="a"
              href={imagePreviewUrl}
              download={downloadFilename(
                imageSession.original_filename,
                imageSession.revision,
                imageSession.current_format,
              )}
              size="sm"
              variant="outline"
            >
              <LuDownload /> Download
            </Button>
          )}
          {imageSession && imageSession.revision > 0 && (
            <Button
              size="sm"
              variant="ghost"
              onClick={onRevertImage}
              disabled={queueDisabled}
              loading={isReverting}
            >
              <LuRotateCcw /> Revert
            </Button>
          )}
          <Button disabled={disableImageSelection} display={{ base: "none", md: "inline-flex" }} onClick={() => fileInputRef.current?.click()} size="sm" variant="ghost">
            {imageSession ? "Replace image" : "Choose image"}
          </Button>
          <ColorModeButton />
          <Button colorPalette="orange" disabled={queueDisabled} form="operation-form" loading={isSubmitting} size="sm" type="submit">
            Queue job
          </Button>
        </HStack>
      </Flex>

      <Input
        ref={fileInputRef}
        accept="image/*"
        aria-label="Choose an image to upload"
        display="none"
        type="file"
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          const selected = event.currentTarget.files?.[0]
          event.currentTarget.value = ""
          if (selected) void onSelectFile(selected)
        }}
      />

      <Grid minH="0" gridTemplateColumns={{ base: "1fr", lg: `${desktopToolRailWidth} minmax(0, 1fr) 320px` }} gridTemplateRows={{ base: "auto minmax(420px, 1fr) auto", lg: "1fr" }}>
        <ToolRail active={activeOperation} onChange={setActiveOperation} />

        <Flex
          as="main"
          minW="0"
          minH="0"
          align="center"
          justify="center"
          position="relative"
          p={{ base: "5", md: "8" }}
          bg="bg.muted"
          backgroundImage="radial-gradient(circle, var(--chakra-colors-border-muted) 1px, transparent 1px)"
          backgroundSize="20px 20px"
          onDragEnter={onDragEnter}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        >
          {isDraggingOver && (
            <Flex
              position="absolute"
              inset="4"
              rounded="2xl"
              borderWidth="2px"
              borderStyle="dashed"
              borderColor="orange.500"
              bg="bg.panel/80"
              backdropFilter="blur(6px)"
              zIndex="30"
              align="center"
              justify="center"
              direction="column"
              gap="2"
              pointerEvents="none"
            >
              <Flex boxSize="14" align="center" justify="center" rounded="xl" bg="orange.subtle" color="orange.fg">
                <LuUpload size="28" />
              </Flex>
              <Text fontWeight="bold" fontSize="lg" color="orange.500">
                Drop image to upload
              </Text>
            </Flex>
          )}

          {imageSession ? (
            <Box
              position="relative"
              maxW="full"
              maxH="full"
              p="3"
              rounded="xl"
              bg="bg.panel"
              shadow="xl"
              borderWidth="1px"
              borderColor="border.subtle"
            >
              <Box
                as="img"
                src={imagePreviewUrl}
                alt={`${previewMode === "original" ? "Original" : "Current"} preview of ${file?.name ?? "selected image"}`}
                display="block"
                maxW="min(68vw, 900px)"
                maxH="calc(100dvh - 220px)"
                objectFit="contain"
                rounded="lg"
                style={{ transform: `scale(${zoom / 100})` }}
              />
              {(hasActiveJob || uploadState === "uploading" || isReverting) && (
                <Flex
                  position="absolute"
                  inset="0"
                  rounded="xl"
                  bg="blackAlpha.600"
                  backdropFilter="blur(4px)"
                  align="center"
                  justify="center"
                  direction="column"
                  gap="3"
                  color="white"
                  zIndex="10"
                >
                  <Spinner color="orange.400" size="xl" />
                  <Text
                    fontSize="xs"
                    fontWeight="semibold"
                    letterSpacing="0.05em"
                    bg="blackAlpha.700"
                    px="3"
                    py="1"
                    rounded="full"
                  >
                    {editorStatus}
                  </Text>
                </Flex>
              )}
            </Box>
          ) : (
            <Stack align="center" gap="5" textAlign="center" maxW="420px">
              <Flex boxSize="16" align="center" justify="center" rounded="2xl" bg="orange.subtle" color="orange.fg">
                <LuUpload size="28" />
              </Flex>
              <Stack gap="1">
                <Heading as="h2" size="lg">Choose an image to begin</Heading>
                <Text color="fg.muted">
                  Preview your source image, configure an operation, then send it to the queue. Or drag and drop a file here.
                </Text>
              </Stack>
              <Button
                colorPalette="orange"
                disabled={disableImageSelection}
                loading={uploadState === "uploading"}
                onClick={() => fileInputRef.current?.click()}
              >
                <LuUpload /> Choose image
              </Button>
            </Stack>
          )}
        </Flex>

        <Box as="aside" bg="bg.panel" borderColor="border.subtle" borderLeftWidth={{ base: "0", lg: "1px" }} borderTopWidth={{ base: "1px", lg: "0" }} overflowY="auto" p={{ base: "5", md: "6" }}>
          <Box as="form" id="operation-form" onSubmit={onQueueJob}>
            <Stack gap="6">
              <Box>
                <Text fontSize="xs" fontWeight="bold" letterSpacing="0.14em" color="fg.muted" mb="2">ADJUSTMENTS</Text>
                <Heading as="h2" size="md">{activeOperation.label}</Heading>
                <Text mt="1" fontSize="sm" color="fg.muted">{activeOperation.description}</Text>
              </Box>

              {activeOperation.type === "COMPOSITE_IMAGE" && (
                <Box p="3" rounded="lg" bg="bg.subtle" borderWidth="1px" borderColor="border.subtle">
                  <Text fontSize="xs" fontWeight="bold" color="fg.muted" mb="2">OVERLAY IMAGE</Text>
                  <HStack gap="2" mb="2" wrap="wrap">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => overlayFileInputRef.current?.click()}
                      loading={isUploadingOverlay}
                    >
                      <LuUpload /> Choose overlay file
                    </Button>
                    {overlaySession && (
                      <Badge colorPalette="orange" size="sm">
                        Session #{overlaySession.id} ({overlaySession.original_filename})
                      </Badge>
                    )}
                  </HStack>
                  <Input
                    ref={overlayFileInputRef}
                    accept="image/*"
                    aria-label="Choose overlay image"
                    display="none"
                    type="file"
                    onChange={onSelectOverlayFile}
                  />
                  {overlayError && <Text fontSize="xs" color="red.500">{overlayError}</Text>}
                </Box>
              )}

              {resolvedFields.length > 0 ? (
                <Stack key={`${activeOperation.type}-${imageSession?.revision ?? 0}-${overlaySession?.id ?? ""}`} gap="4">
                  {resolvedFields.map((field) => (
                    <FieldControl
                      key={field.name}
                      field={
                        field.name === "overlayImageSessionId" && overlaySession
                          ? { ...field, defaultValue: overlaySession.id }
                          : field
                      }
                    />
                  ))}
                </Stack>
              ) : (
                <Box p="4" rounded="lg" bg="bg.subtle" borderWidth="1px" borderColor="border.subtle"><Text fontSize="sm">This operation has no additional settings.</Text></Box>
              )}
              <Box pt="4" borderTopWidth="1px" borderColor="border.subtle">
                <Text fontSize="xs" color="fg.muted">Backend operation</Text>
                <Text mt="1" fontFamily="mono" fontSize="xs" fontWeight="semibold">{activeOperation.type}</Text>
              </Box>
              <Field.Root invalid={Boolean(error)}>
                <Text aria-live="polite" fontSize="sm" role="status" color="fg.muted">{editorStatus}</Text>
                {error && <Field.ErrorText role="alert">{error}</Field.ErrorText>}
              </Field.Root>
            </Stack>
          </Box>
        </Box>
      </Grid>

      <Flex as="footer" align="center" justify="space-between" gap="3" px={{ base: "3", md: "5" }} bg="bg.panel" borderTopWidth="1px" borderColor="border.subtle">
        <HStack gap="2" minW="0" truncate>
          <Text minW="0" truncate fontSize="xs" color="fg.muted">
            {imageSession ? (
              formatComparisonSummary({
                origWidth: imageSession.original_width,
                origHeight: imageSession.original_height,
                origBytes: imageSession.original_size_bytes,
                origFormat: imageSession.original_format,
                currWidth: imageSession.current_width,
                currHeight: imageSession.current_height,
                currBytes: imageSession.current_size_bytes,
                currFormat: imageSession.current_format,
                revision: imageSession.revision,
              })
            ) : file ? (
              `${file.name} · ${(file.size / 1024 / 1024).toFixed(2)} MB`
            ) : (
              "No image selected"
            )}
          </Text>
          {imageSession && imageSession.revision > 0 && (
            <Badge
              colorPalette={
                imageSession.current_size_bytes < imageSession.original_size_bytes
                  ? "green"
                  : imageSession.current_size_bytes > imageSession.original_size_bytes
                    ? "orange"
                    : "gray"
              }
              size="xs"
            >
              {formatByteSavings(
                imageSession.original_size_bytes,
                imageSession.current_size_bytes,
              )}
            </Badge>
          )}
        </HStack>
        <HStack gap="1">
          <Button aria-pressed={previewMode === "original"} display={{ base: "none", sm: "inline-flex" }} onClick={() => setPreviewMode("original")} size="xs" variant={previewMode === "original" ? "subtle" : "ghost"}>Before</Button>
          <Button aria-pressed={previewMode === "current"} display={{ base: "none", sm: "inline-flex" }} onClick={() => setPreviewMode("current")} size="xs" variant={previewMode === "current" ? "subtle" : "ghost"}>After</Button>
          <IconButton aria-label="Zoom out" size="xs" variant="ghost" onClick={() => setZoom((value) => Math.max(25, value - 25))}><LuMinimize2 /></IconButton>
          <Text w="10" textAlign="center" fontFamily="mono" fontSize="xs">{zoom}%</Text>
          <IconButton aria-label="Zoom in" size="xs" variant="ghost" onClick={() => setZoom((value) => Math.min(150, value + 25))}><LuMaximize2 /></IconButton>
          <Button size="xs" variant="ghost" onClick={() => setZoom(75)}>Fit</Button>
        </HStack>
      </Flex>
    </Grid>
  )
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

export default App
