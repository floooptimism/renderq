import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react"
import {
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
  LuRotateCw,
  LuScanLine,
  LuSparkles,
  LuUpload,
  LuWandSparkles,
} from "react-icons/lu"

import { ColorModeButton } from "./components/ui/color-mode"
import { desktopToolRailWidth } from "./editor-layout"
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
  const [zoom, setZoom] = useState(75)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const previewUrl = useMemo(() => file ? URL.createObjectURL(file) : "", [file])

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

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
          <Button display={{ base: "none", md: "inline-flex" }} size="sm" variant="ghost">Jobs</Button>
          <ColorModeButton />
          <Button colorPalette="orange" disabled={!file} size="sm"><LuDownload /> Queue job</Button>
        </HStack>
      </Flex>

      <Grid minH="0" gridTemplateColumns={{ base: "1fr", lg: `${desktopToolRailWidth} minmax(0, 1fr) 320px` }} gridTemplateRows={{ base: "auto minmax(420px, 1fr) auto", lg: "1fr" }}>
        <ToolRail active={activeOperation} onChange={setActiveOperation} />

        <Flex as="main" minW="0" minH="0" align="center" justify="center" p={{ base: "5", md: "8" }} bg="bg.muted" backgroundImage="radial-gradient(circle, var(--chakra-colors-border-muted) 1px, transparent 1px)" backgroundSize="20px 20px">
          {previewUrl ? (
            <Box maxW="full" maxH="full" p="3" rounded="xl" bg="bg.panel" shadow="xl" borderWidth="1px" borderColor="border.subtle">
              <Box as="img" src={previewUrl} alt={`Preview of ${file?.name ?? "selected image"}`} display="block" maxW="min(68vw, 900px)" maxH="calc(100dvh - 220px)" objectFit="contain" rounded="lg" style={{ transform: `scale(${zoom / 100})` }} />
            </Box>
          ) : (
            <Stack align="center" gap="5" textAlign="center" maxW="420px">
              <Flex boxSize="16" align="center" justify="center" rounded="2xl" bg="orange.subtle" color="orange.fg"><LuUpload size="28" /></Flex>
              <Stack gap="1">
                <Heading as="h2" size="lg">Choose an image to begin</Heading>
                <Text color="fg.muted">Preview your source image, configure an operation, then send it to the queue.</Text>
              </Stack>
              <Button colorPalette="orange" onClick={() => fileInputRef.current?.click()}><LuUpload /> Choose image</Button>
              <Input ref={fileInputRef} accept="image/*" display="none" type="file" onChange={(event: ChangeEvent<HTMLInputElement>) => setFile(event.target.files?.[0] ?? null)} />
            </Stack>
          )}
        </Flex>

        <Box as="aside" bg="bg.panel" borderColor="border.subtle" borderLeftWidth={{ base: "0", lg: "1px" }} borderTopWidth={{ base: "1px", lg: "0" }} overflowY="auto" p={{ base: "5", md: "6" }}>
          <Stack gap="6">
            <Box>
              <Text fontSize="xs" fontWeight="bold" letterSpacing="0.14em" color="fg.muted" mb="2">ADJUSTMENTS</Text>
              <Heading as="h2" size="md">{activeOperation.label}</Heading>
              <Text mt="1" fontSize="sm" color="fg.muted">{activeOperation.description}</Text>
            </Box>
            {activeOperation.fields.length > 0 ? (
              <Stack key={activeOperation.type} gap="4">
                {activeOperation.fields.map((field) => <FieldControl key={field.name} field={field} />)}
              </Stack>
            ) : (
              <Box p="4" rounded="lg" bg="bg.subtle" borderWidth="1px" borderColor="border.subtle"><Text fontSize="sm">This operation has no additional settings.</Text></Box>
            )}
            <Box pt="4" borderTopWidth="1px" borderColor="border.subtle">
              <Text fontSize="xs" color="fg.muted">Backend operation</Text>
              <Text mt="1" fontFamily="mono" fontSize="xs" fontWeight="semibold">{activeOperation.type}</Text>
            </Box>
          </Stack>
        </Box>
      </Grid>

      <Flex as="footer" align="center" justify="space-between" gap="3" px={{ base: "3", md: "5" }} bg="bg.panel" borderTopWidth="1px" borderColor="border.subtle">
        <Text minW="0" truncate fontSize="xs" color="fg.muted">{file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB` : "No image selected"}</Text>
        <HStack gap="1">
          <Button display={{ base: "none", sm: "inline-flex" }} size="xs" variant="subtle">Before</Button>
          <Button display={{ base: "none", sm: "inline-flex" }} size="xs" variant="ghost">After</Button>
          <IconButton aria-label="Zoom out" size="xs" variant="ghost" onClick={() => setZoom((value) => Math.max(25, value - 25))}><LuMinimize2 /></IconButton>
          <Text w="10" textAlign="center" fontFamily="mono" fontSize="xs">{zoom}%</Text>
          <IconButton aria-label="Zoom in" size="xs" variant="ghost" onClick={() => setZoom((value) => Math.min(150, value + 25))}><LuMaximize2 /></IconButton>
          <Button size="xs" variant="ghost" onClick={() => setZoom(75)}>Fit</Button>
        </HStack>
      </Flex>
    </Grid>
  )
}

export default App
