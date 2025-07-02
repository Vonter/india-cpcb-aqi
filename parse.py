#!/usr/bin/env python3
import pandas as pd
from pathlib import Path
import re
import logging
import json
from tqdm import tqdm

# Set up logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

def load_stations_data(file_path: str) -> dict:
    """Load and parse the stations JSON file."""
    with open(file_path, 'r', encoding='utf-8') as f:
        return json.load(f)

def create_city_state_mapping(data: dict) -> dict:
    """Create a mapping from city names to their respective states."""
    city_state_map = {}
    
    # Extract city-state mapping from the cities section
    cities = data['dropdown']['cities']
    for state, city_list in cities.items():
        for city_info in city_list:
            city_name = city_info['value']
            city_state_map[city_name] = state
    
    return city_state_map

def create_station_city_mapping(data: dict) -> dict:
    """Create a mapping from station IDs to their respective cities."""
    station_city_map = {}
    
    # Extract station-city mapping from the stations section
    stations = data['dropdown']['stations']
    for city, station_list in stations.items():
        for station_info in station_list:
            station_id = station_info['value']
            station_city_map[station_id] = city
    
    return station_city_map

def get_station_location(station_dir_name: str, station_city_map: dict, city_state_map: dict, stations_data: dict) -> tuple:
    """
    Get state and city for a station directory name.
    
    Args:
        station_dir_name: Directory name (e.g., 'Sector_6_Panchkula_HSPCB')
        station_city_map: Mapping from station_id to city
        city_state_map: Mapping from city to state
        stations_data: Full stations data for detailed matching
        
    Returns:
        Tuple of (state, city, station_id) or ("Unknown", "Unknown", None) if not found
    """
    # Normalize the station directory name for matching
    station_dir_normalized = station_dir_name.lower().replace('_', ' ').replace('-', ' ')
    station_dir_parts = station_dir_normalized.split()
    
    # First approach: Try to match by city name in directory name
    for station_id, city in station_city_map.items():
        city_normalized = city.lower().replace('_', ' ').replace('-', ' ')
        city_parts = city_normalized.split()
        
        # If city name appears in station directory name, it's likely a match
        if any(part in station_dir_parts for part in city_parts):
            state = city_state_map.get(city, "Unknown")
            return state, city, station_id
    
    # Second approach: Try to match by station name details
    stations = stations_data.get('dropdown', {}).get('stations', {})
    for city, station_list in stations.items():
        for station_info in station_list:
            station_label = station_info.get('label', '').lower()
            station_label_normalized = station_label.replace('_', ' ').replace('-', ' ').replace(',', ' ')
            station_label_parts = station_label_normalized.split()
            
            # Check if significant parts of the station name match the directory name
            matches = sum(1 for part in station_label_parts 
                         if len(part) > 2 and part in station_dir_parts)
            
            # If we have multiple matches, it's likely the same station
            if matches >= 2:
                state = city_state_map.get(city, "Unknown")
                return state, city, station_info['value']
    
    return "Unknown", "Unknown", None

def extract_station_info(station_dir):
    """Extract station name from directory name."""
    # Remove underscores and replace with spaces
    station_name = station_dir.replace('_', ' ')
    return station_name

def extract_year_month(filename):
    """Extract year and month from filename like '2023_December.xlsx'."""
    pattern = r'(\d{4})_(\w+)\.xlsx'
    match = re.match(pattern, filename)
    if match:
        year = int(match.group(1))
        month_name = match.group(2)
        # Convert month name to number
        month_mapping = {
            'January': 1, 'February': 2, 'March': 3, 'April': 4,
            'May': 5, 'June': 6, 'July': 7, 'August': 8,
            'September': 9, 'October': 10, 'November': 11, 'December': 12
        }
        month = month_mapping.get(month_name, None)
        return year, month
    return None, None

def parse_xlsx_file(filepath, station_name, year, month, state=None, city=None, station_id=None):
    """Parse a single XLSX file and return a DataFrame."""
    try:
        # Read the Excel file
        df = pd.read_excel(filepath)
        
        # Check if the file is empty or has no data
        if df.empty:
            return None
        
        # Check if required columns exist
        if 'Date' not in df.columns:
            logger.warning(f"No 'Date' column in {filepath}")
            return None
        
        # Get hourly columns (should be in format HH:MM:SS)
        hourly_cols = [col for col in df.columns if col != 'Date' and ':' in str(col)]
        
        if not hourly_cols:
            logger.warning(f"No hourly columns found in {filepath}")
            return None

        # Drop rows where Date is NaN
        df = df.dropna(subset=['Date'])
        
        # Convert Date column to Int64
        df['Date'] = df['Date'].astype('Int64')

        # Combine Year, Month, and Date into a single Date column
        try:
            df['Date'] = pd.to_datetime(df['Date'].astype(str) + f'-{month:02d}-{year}', format='%d-%m-%Y', errors='coerce')
        except Exception as e:
            logger.warning(f"Error processing dates in {filepath}: {e}")
        
        # Convert hourly columns to Int64 (nullable integer type)
        for col in hourly_cols:
            df[col] = pd.to_numeric(df[col], errors='coerce').astype('Int64')
        
        # Add metadata columns
        df['Station ID'] = station_id or "Unknown"
        df['State'] = state or "Unknown"
        df['City'] = city or "Unknown"
        df['Station Name'] = station_name
        df['File Path'] = str(filepath)
        
        # Reorder columns to put metadata first
        cols = ['Station ID', 'State', 'City', 'Station Name', 'File Path', 'Date'] + hourly_cols
        df = df[cols]
        
        return df
        
    except Exception as e:
        logger.error(f"Error processing {filepath}: {str(e)}")
        return None

def main():
    """Main function to process all XLSX files."""
    
    logger.info("Starting XLSX parsing process...")
    
    # Load stations data for city/state mapping
    logger.info("Loading stations data for city/state mapping...")
    try:
        stations_data = load_stations_data('stations.json')
        city_state_map = create_city_state_mapping(stations_data)
        station_city_map = create_station_city_mapping(stations_data)
        logger.info(f"Loaded mappings for {len(city_state_map)} cities and {len(station_city_map)} stations")
    except Exception as e:
        logger.error(f"Error loading stations data: {e}")
        logger.info("Proceeding without city/state mapping...")
        city_state_map = {}
        station_city_map = {}
    
    # Define paths
    xlsx_dir = Path('xlsx')
    output_dir = Path('data')
    
    # Create output directory if it doesn't exist
    output_dir.mkdir(exist_ok=True)
    
    if not xlsx_dir.exists():
        logger.error(f"Directory {xlsx_dir} does not exist!")
        return
    
    # List to store all DataFrames
    all_dataframes = []
    
    # First pass: collect all files to process
    files_to_process = []
    for station_dir in xlsx_dir.iterdir():
        if not station_dir.is_dir():
            continue
            
        station_name = extract_station_info(station_dir.name)
        state, city, station_id = get_station_location(station_dir.name, station_city_map, city_state_map, stations_data)
        
        # Collect all XLSX files in the station directory
        for xlsx_file in station_dir.glob('*.xlsx'):
            year, month = extract_year_month(xlsx_file.name)
            if year is None or month is None:
                logger.warning(f"Could not extract year/month from {xlsx_file.name}")
                continue
            
            files_to_process.append({
                'file_path': xlsx_file,
                'station_name': station_name,
                'year': year,
                'month': month,
                'state': state,
                'city': city,
                'station_id': station_id
            })
    
    total_files = len(files_to_process)
    logger.info(f"Found {total_files} XLSX files to process")
    
    # Process files with progress bar
    with tqdm(total=total_files, desc="Processing XLSX files", unit="file") as pbar:
        for file_info in files_to_process:
            # Parse the file with state and city information
            df = parse_xlsx_file(
                file_info['file_path'], 
                file_info['station_name'], 
                file_info['year'], 
                file_info['month'], 
                file_info['state'], 
                file_info['city'], 
                file_info['station_id']
            )
            if df is not None:
                all_dataframes.append(df)
            
            pbar.update(1)
    
    if not all_dataframes:
        logger.error("No data was successfully processed!")
        return
    
    logger.info(f"Combining {len(all_dataframes)} DataFrames...")
    
    # Combine all DataFrames
    combined_df = pd.concat(all_dataframes, ignore_index=True)
    logger.info(f"Number of rows after combining: {len(combined_df)}")
    
    # Drop rows where all hourly data is blank
    hourly_columns = [col for col in combined_df.columns if ':' in str(col)]
    if hourly_columns:
        combined_df = combined_df.dropna(subset=hourly_columns, how='all')
        logger.info(f"Number of rows after dropping blank hourly data: {len(combined_df)}")
    
    # Sort by State, City, Station Name, Date for better organization
    combined_df = combined_df.sort_values(['State', 'City', 'Station Name', 'Date'])
    
    # Save as Parquet file with file path information
    combined_parquet_path = output_dir / 'combined.parquet'
    logger.info(f"Saving combined Parquet file with file paths to {combined_parquet_path}...")
    combined_df.to_parquet(combined_parquet_path, index=False)
    
    # Create a copy without file path for the standard output files
    combined_df = combined_df.drop(columns=['File Path'])
    
    # Save as Parquet file (without file path)
    parquet_path = output_dir / 'cpcb-aqi.parquet'
    logger.info(f"Saving Parquet file to {parquet_path}...")
    combined_df.to_parquet(parquet_path, index=False)
    
    # Save as compressed CSV file (without file path)
    csv_path = output_dir / 'cpcb-aqi.csv.gz'
    logger.info(f"Saving compressed CSV file to {csv_path}...")
    combined_df.to_csv(csv_path, index=False, compression='gzip')

if __name__ == "__main__":
    main()