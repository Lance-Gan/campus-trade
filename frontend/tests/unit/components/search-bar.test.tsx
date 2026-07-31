import {
  MenuItem,
  TextField,
} from '@mui/material'
import {
  render,
  screen,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  useState,
} from 'react'
import {
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import SearchBar, {
  type SearchOption,
} from '@/components/SearchBar'

type SearchField =
  | 'TITLE'
  | 'SELLER'

const options:
  SearchOption<SearchField>[] = [
    {
      label: 'Title',
      value: 'TITLE',
    },
    {
      label: 'Seller',
      value: 'SELLER',
    },
  ]

type HarnessProps = {
  onFieldChange?:
    (field: SearchField) => void

  onKeywordChange?:
    (keyword: string) => void

  onReset?:
    () => void
}

function SearchBarHarness({
  onFieldChange =
    () => {},

  onKeywordChange =
    () => {},

  onReset =
    () => {},
}: HarnessProps) {
  const [
    field,
    setField,
  ] = useState<SearchField>(
    'TITLE',
  )

  const [
    keyword,
    setKeyword,
  ] = useState('')

  const [
    status,
    setStatus,
  ] = useState('ALL')

  return (
    <SearchBar
      field={field}
      keyword={keyword}
      options={options}
      placeholder="Enter goods keyword"
      onFieldChange={(value) => {
        setField(value)
        onFieldChange(value)
      }}
      onKeywordChange={(value) => {
        setKeyword(value)
        onKeywordChange(value)
      }}
      onReset={() => {
        setField('TITLE')
        setKeyword('')
        setStatus('ALL')
        onReset()
      }}
    >
      <TextField
        select
        size="small"
        label="Status"
        value={status}
        onChange={(event) =>
          setStatus(
            event.target.value,
          )
        }
      >
        <MenuItem value="ALL">
          All Statuses
        </MenuItem>

        <MenuItem value="ACTIVE">
          ACTIVE
        </MenuItem>
      </TextField>
    </SearchBar>
  )
}

describe('SearchBar', () => {
  it('should render the search controls', () => {
    render(
      <SearchBarHarness />,
    )

    expect(
      screen.getByRole(
        'combobox',
        {
          name: 'Search Field',
        },
      ),
    ).toBeInTheDocument()

    expect(
      screen.getByLabelText(
        'Keyword',
      ),
    ).toBeInTheDocument()

    expect(
      screen.getByRole(
        'combobox',
        {
          name: 'Status',
        },
      ),
    ).toBeInTheDocument()

    expect(
      screen.getByRole(
        'button',
        {
          name: 'Reset',
        },
      ),
    ).toBeInTheDocument()
  })

  it('should change the search field', async () => {
    const user =
      userEvent.setup()

    const onFieldChange =
      vi.fn()

    render(
      <SearchBarHarness
        onFieldChange={
          onFieldChange
        }
      />,
    )

    await user.click(
      screen.getByRole(
        'combobox',
        {
          name: 'Search Field',
        },
      ),
    )

    await user.click(
      screen.getByRole(
        'option',
        {
          name: 'Seller',
        },
      ),
    )

    expect(
      onFieldChange,
    ).toHaveBeenLastCalledWith(
      'SELLER',
    )
  })

  it('should update the keyword', async () => {
    const user =
      userEvent.setup()

    const onKeywordChange =
      vi.fn()

    render(
      <SearchBarHarness
        onKeywordChange={
          onKeywordChange
        }
      />,
    )

    await user.type(
      screen.getByLabelText(
        'Keyword',
      ),
      'keyboard',
    )

    expect(
      onKeywordChange,
    ).toHaveBeenLastCalledWith(
      'keyboard',
    )
  })

  it('should reset the search controls', async () => {
    const user =
      userEvent.setup()

    const onReset =
      vi.fn()

    render(
      <SearchBarHarness
        onReset={onReset}
      />,
    )

    await user.type(
      screen.getByLabelText(
        'Keyword',
      ),
      'laptop',
    )

    await user.click(
      screen.getByRole(
        'button',
        {
          name: 'Reset',
        },
      ),
    )

    expect(
      onReset,
    ).toHaveBeenCalledTimes(1)

    expect(
      screen.getByLabelText(
        'Keyword',
      ),
    ).toHaveValue('')
  })
})